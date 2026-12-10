package com.aetheris.learning.repository;

import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;
import org.springframework.transaction.annotation.Transactional;

import java.util.ArrayList;
import java.util.List;

@Repository
public class CourseProgressRepository {
    private final JdbcTemplate jdbc;

    public CourseProgressRepository(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    public enum Action {
        VISIT, READ, PASS_CHECK
    }

    public record Lesson(String lessonId, boolean read, boolean selfCheckPassed) {
    }

    public record Snapshot(String lastLessonId, List<Lesson> lessons) {
    }

    public Snapshot find(long uid) {
        return jdbc.query("""
                SELECT lesson_id, read_completed, self_check_passed,
                       FIRST_VALUE(CASE WHEN last_visited_at IS NOT NULL THEN lesson_id END)
                           OVER (ORDER BY last_visited_at DESC NULLS LAST, lesson_id) AS last_lesson_id
                FROM learning.course_progress
                WHERE learner_uid = ?
                ORDER BY lesson_id
                """, rows -> {
            if (!rows.next()) {
                return new Snapshot(null, List.of());
            }
            String lastLessonId = rows.getString("last_lesson_id");
            List<Lesson> lessons = new ArrayList<>();
            do {
                lessons.add(new Lesson(rows.getString("lesson_id"), rows.getBoolean("read_completed"),
                        rows.getBoolean("self_check_passed")));
            } while (rows.next());
            return new Snapshot(lastLessonId, List.copyOf(lessons));
        }, uid);
    }

    @Transactional
    public Snapshot update(long uid, String lessonId, Action action) {
        jdbc.update("""
                INSERT INTO learning.course_progress AS progress
                    (learner_uid, lesson_id, last_visited_at, read_completed, self_check_passed)
                VALUES (?, ?, CASE WHEN ? THEN clock_timestamp() END, ?, ?)
                ON CONFLICT (learner_uid, lesson_id) DO UPDATE SET
                    last_visited_at = GREATEST(progress.last_visited_at, EXCLUDED.last_visited_at),
                    read_completed = progress.read_completed OR EXCLUDED.read_completed,
                    self_check_passed = progress.self_check_passed OR EXCLUDED.self_check_passed
                """, uid, lessonId, action == Action.VISIT, action == Action.READ, action == Action.PASS_CHECK);
        return find(uid);
    }
}
