package com.aetheris.learning.web;

import com.aetheris.learning.repository.CourseProgressRepository;
import com.aetheris.learning.repository.CourseProgressRepository.Action;
import com.aetheris.learning.repository.CourseProgressRepository.Snapshot;
import com.aetheris.learning.security.CurrentUser;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import org.springframework.http.CacheControl;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestAttribute;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.Set;

@RestController
@RequestMapping("/api/learning/course-progress")
public class CourseProgressController {
    /** 教材章节 ID 与 Web 端 courseMap.ts 保持一致。 */
    private static final Set<String> LESSON_IDS = Set.of(
            "sql", "sql-types", "sql-filter", "sql-group", "grain", "sql-joins", "sql-subqueries", "windows",
            "sql-top", "sql-streak", "sql-retention", "sql-funnel", "sql-session", "sql-balance", "sql-snapshot", "sql-audit",
            "mysql", "mysql-index", "mysql-plan", "mysql-transaction", "mysql-lock", "mysql-logs", "mysql-replica",
            "mysql-cdc", "mysql-design", "mysql-incident",
            "linux", "shell", "git-test", "java", "java-collections", "java-io", "java-jvm", "java-concurrency",
            "java-jdbc", "java-pipeline",
            "model", "warehouse", "incremental", "operations", "realtime",
            "dim-design", "fact-design", "scd", "warehouse-load", "warehouse-tests", "warehouse-repair",
            "warehouse-cost", "warehouse-case",
            "hadoop", "hdfs", "hdfs-recovery", "yarn", "mapreduce", "shuffle", "files", "hive",
            "hive-joins", "hive-tuning", "zookeeper", "batch-incident",
            "spark-start", "spark-plan", "spark-join", "spark-skew", "spark-memory", "spark-sql", "kafka",
            "kafka-replay", "kafka-reliability", "flink", "flink-time", "flink-state", "flink-checkpoint", "stream-incident",
            "metrics", "analysis", "quality", "governance", "privacy", "metrics-design", "portfolio");

    private final CourseProgressRepository progress;

    public CourseProgressController(CourseProgressRepository progress) {
        this.progress = progress;
    }

    public record UpdateInput(@NotBlank String action) {
    }

    @GetMapping
    public ResponseEntity<Snapshot> find(@RequestAttribute(CurrentUser.ATTRIBUTE) CurrentUser user) {
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(progress.find(user.uid()));
    }

    @PutMapping("/{lessonId}")
    public ResponseEntity<Snapshot> update(@RequestAttribute(CurrentUser.ATTRIBUTE) CurrentUser user,
                                           @PathVariable String lessonId,
                                           @Valid @RequestBody UpdateInput input) {
        if (!LESSON_IDS.contains(lessonId)) {
            throw new IllegalArgumentException("未知课程章节");
        }
        Action action = switch (input.action()) {
            case "visit" -> Action.VISIT;
            case "read" -> Action.READ;
            case "pass-check" -> Action.PASS_CHECK;
            default -> throw new IllegalArgumentException("未知课程进度操作");
        };
        return ResponseEntity.ok().cacheControl(CacheControl.noStore())
                .body(progress.update(user.uid(), lessonId, action));
    }
}
