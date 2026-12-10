CREATE TABLE learning.course_progress (
    learner_uid       BIGINT      NOT NULL CHECK (learner_uid > 0),
    lesson_id         VARCHAR(32) NOT NULL,
    last_visited_at   TIMESTAMPTZ,
    read_completed    BOOLEAN     NOT NULL DEFAULT false,
    self_check_passed BOOLEAN     NOT NULL DEFAULT false,
    PRIMARY KEY (learner_uid, lesson_id)
);
