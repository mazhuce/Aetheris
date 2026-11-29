CREATE TABLE learning.personal_note (
    id          BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    learner_uid BIGINT NOT NULL,
    kind        VARCHAR(12) NOT NULL CHECK (kind IN ('knowledge', 'memory')),
    title       VARCHAR(80) NOT NULL CHECK (length(btrim(title)) > 0),
    content     VARCHAR(1600) NOT NULL CHECK (length(btrim(content)) > 0),
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_personal_note_learner ON learning.personal_note (learner_uid, id DESC);
