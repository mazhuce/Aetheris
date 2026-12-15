package com.aetheris.learning.web;

import com.aetheris.learning.grading.SqlSandboxExecutor;
import com.aetheris.learning.security.CurrentUser;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import org.springframework.http.CacheControl;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestAttribute;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

import java.util.List;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.Semaphore;

@RestController
public class CourseExampleController {
    private final SqlSandboxExecutor executor;
    private final Set<Long> running = ConcurrentHashMap.newKeySet();
    // 给实训判分和登录后的普通请求留出连接。试跑不排长队。
    private final Semaphore slots = new Semaphore(3);

    public CourseExampleController(SqlSandboxExecutor executor) {
        this.executor = executor;
    }

    public record Example(@NotBlank @Size(max = 4000) String sql) {}
    public record Result(List<String> columns, List<List<String>> rows, boolean truncated) {}

    @PostMapping("/api/learning/course-examples/preview")
    public ResponseEntity<Result> preview(@RequestAttribute(CurrentUser.ATTRIBUTE) CurrentUser user,
                                          @Valid @RequestBody Example input) {
        if (!running.add(user.uid())) {
            throw new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS, "已有示例在运行，请稍后再试。");
        }
        try {
            if (!slots.tryAcquire()) {
                throw new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS, "当前试跑人数较多，请稍后再试。");
            }
            try {
                var output = executor.previewExample(input.sql());
                return ResponseEntity.ok().cacheControl(CacheControl.noStore())
                        .body(new Result(output.columns(), output.rows(), output.truncated()));
            } catch (SqlSandboxExecutor.SqlExecutionException invalid) {
                throw new IllegalArgumentException(invalid.getMessage());
            } finally {
                slots.release();
            }
        } finally {
            running.remove(user.uid());
        }
    }
}
