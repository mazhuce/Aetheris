package com.aetheris.learning.web;

import com.aetheris.learning.security.CurrentUser;
import com.aetheris.learning.service.GmvWorkspaceService;
import com.aetheris.learning.service.GmvWorkspaceService.Command;
import com.aetheris.learning.service.GmvWorkspaceService.Scenario;
import com.aetheris.learning.service.GmvWorkspaceService.Snapshot;
import jakarta.validation.Valid;
import org.springframework.http.CacheControl;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestAttribute;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/learning/projects/proj-gmv/workspace")
public class GmvWorkspaceController {
    private final GmvWorkspaceService workspace;

    public GmvWorkspaceController(GmvWorkspaceService workspace) {
        this.workspace = workspace;
    }

    @GetMapping
    public ResponseEntity<Snapshot> find(@RequestAttribute(CurrentUser.ATTRIBUTE) CurrentUser user) {
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(workspace.load(user.uid()));
    }

    @PostMapping
    public ResponseEntity<Snapshot> apply(@RequestAttribute(CurrentUser.ATTRIBUTE) CurrentUser user,
                                          @Valid @RequestBody Command input) {
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(workspace.apply(user.uid(), input));
    }

    @GetMapping("/multi-day")
    public ResponseEntity<Snapshot> findMultiDay(@RequestAttribute(CurrentUser.ATTRIBUTE) CurrentUser user) {
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(workspace.load(user.uid(), Scenario.MULTI_DAY));
    }

    @PostMapping("/multi-day")
    public ResponseEntity<Snapshot> applyMultiDay(@RequestAttribute(CurrentUser.ATTRIBUTE) CurrentUser user,
                                                  @Valid @RequestBody Command input) {
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(workspace.apply(user.uid(), Scenario.MULTI_DAY, input));
    }
}
