package com.aetheris.learning.repository;

import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowMapper;
import org.springframework.stereotype.Repository;

import java.time.Instant;
import java.util.List;
import java.util.Optional;

@Repository
public class PersonalNoteRepository {
    private static final String FIELDS = "id, kind, title, content, updated_at";
    private static final int PAGE_SIZE = 20;
    private static final RowMapper<Note> NOTE = (rs, row) -> new Note(
            rs.getLong("id"), rs.getString("kind"), rs.getString("title"), rs.getString("content"),
            rs.getTimestamp("updated_at").toInstant());

    private final JdbcTemplate jdbc;

    public PersonalNoteRepository(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    public record Note(long id, String kind, String title, String content, Instant updatedAt) {
    }

    public record Page(List<Note> items, Long before) {
    }

    public Page list(long uid, long before) {
        List<Note> results = jdbc.query(
                "SELECT " + FIELDS + " FROM learning.personal_note WHERE learner_uid = ? AND id < ? ORDER BY id DESC LIMIT ?",
                NOTE, uid, before, PAGE_SIZE + 1);
        if (results.size() <= PAGE_SIZE) {
            return new Page(results, null);
        }
        List<Note> page = List.copyOf(results.subList(0, PAGE_SIZE));
        return new Page(page, page.getLast().id());
    }

    public Note create(long uid, String kind, String title, String content) {
        return jdbc.queryForObject("""
                INSERT INTO learning.personal_note (learner_uid, kind, title, content)
                VALUES (?, ?, ?, ?) RETURNING
                """ + FIELDS, NOTE, uid, kind, title, content);
    }

    public Optional<Note> find(long uid, long id) {
        return jdbc.query("SELECT " + FIELDS + " FROM learning.personal_note WHERE learner_uid = ? AND id = ?",
                NOTE, uid, id).stream().findFirst();
    }

    public Optional<Note> update(long uid, long id, String kind, String title, String content) {
        return jdbc.query("""
                UPDATE learning.personal_note SET kind = ?, title = ?, content = ?, updated_at = now()
                WHERE learner_uid = ? AND id = ? RETURNING
                """ + FIELDS, NOTE, kind, title, content, uid, id).stream().findFirst();
    }

    public boolean delete(long uid, long id) {
        return jdbc.update("DELETE FROM learning.personal_note WHERE learner_uid = ? AND id = ?", uid, id) == 1;
    }
}
