package com.aetheris.learning.web;

import com.aetheris.learning.repository.PersonalNoteRepository;
import com.aetheris.learning.repository.PersonalNoteRepository.Note;
import com.aetheris.learning.repository.PersonalNoteRepository.Page;
import com.aetheris.learning.security.CurrentUser;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;
import org.springframework.http.CacheControl;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestAttribute;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/api/learning/personal-notes")
public class PersonalNoteController {
    private final PersonalNoteRepository notes;

    public PersonalNoteController(PersonalNoteRepository notes) {
        this.notes = notes;
    }

    public record NoteInput(
            @NotBlank @Pattern(regexp = "knowledge|memory") String kind,
            @NotBlank @Size(max = 80) String title,
            @NotBlank @Size(max = 1600) String content) {
    }

    @GetMapping
    public ResponseEntity<Page> list(@RequestAttribute(CurrentUser.ATTRIBUTE) CurrentUser user,
                                     @RequestParam(defaultValue = "9223372036854775807") long before) {
        if (before < 1) {
            throw new IllegalArgumentException("分页参数无效");
        }
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(notes.list(user.uid(), before));
    }

    @PostMapping
    public ResponseEntity<Note> create(@RequestAttribute(CurrentUser.ATTRIBUTE) CurrentUser user,
                                        @Valid @RequestBody NoteInput input) {
        return ResponseEntity.status(HttpStatus.CREATED).cacheControl(CacheControl.noStore())
                .body(notes.create(user.uid(), input.kind(), input.title().strip(), input.content().strip()));
    }

    @GetMapping("/{id}")
    public ResponseEntity<Note> find(@RequestAttribute(CurrentUser.ATTRIBUTE) CurrentUser user, @PathVariable long id) {
        return ResponseEntity.ok().cacheControl(CacheControl.noStore())
                .body(notes.find(user.uid(), id).orElseThrow(PersonalNoteController::missing));
    }

    @PutMapping("/{id}")
    public ResponseEntity<Note> update(@RequestAttribute(CurrentUser.ATTRIBUTE) CurrentUser user,
                                        @PathVariable long id, @Valid @RequestBody NoteInput input) {
        Note updated = notes.update(user.uid(), id, input.kind(), input.title().strip(), input.content().strip())
                .orElseThrow(PersonalNoteController::missing);
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(updated);
    }

    @DeleteMapping("/{id}")
    public ResponseEntity<Void> delete(@RequestAttribute(CurrentUser.ATTRIBUTE) CurrentUser user, @PathVariable long id) {
        if (!notes.delete(user.uid(), id)) {
            throw missing();
        }
        return ResponseEntity.noContent().build();
    }

    private static ResponseStatusException missing() {
        return new ResponseStatusException(HttpStatus.NOT_FOUND, "找不到这条资料");
    }
}
