package com.aetheris.learning.web;

import com.aetheris.learning.repository.PersonalNoteRepository;
import com.aetheris.learning.security.CurrentUser;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.core.io.ClassPathResource;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DriverManagerDataSource;
import org.springframework.jdbc.datasource.init.ResourceDatabasePopulator;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

import static org.springframework.http.MediaType.APPLICATION_JSON;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@EnabledIfEnvironmentVariable(named = "AETHERIS_TEACHER_TEST_JDBC",
        matches = "^jdbc:postgresql://127\\.0\\.0\\.1:[0-9]+/aetheris_teacher_test$")
class PersonalNotePostgresIT {
    private static final String NOTES = "/api/learning/personal-notes";
    private static final String EXAMPLE = """
            {"kind":"memory","title":"订单对账","content":"核对了订单总数。"}
            """;
    private static MockMvc web;
    private static PersonalNoteRepository notes;

    @BeforeAll
    static void setup() {
        var source = new DriverManagerDataSource(System.getenv("AETHERIS_TEACHER_TEST_JDBC"), "teacher_fixture", "");
        JdbcTemplate jdbc = new JdbcTemplate(source);
        jdbc.execute("CREATE SCHEMA IF NOT EXISTS learning");
        if (!Boolean.TRUE.equals(jdbc.queryForObject("SELECT to_regclass('learning.personal_note') IS NOT NULL", Boolean.class))) {
            new ResourceDatabasePopulator(new ClassPathResource("db/migration/V38__personal_learning_notes.sql")).execute(source);
        }
        notes = new PersonalNoteRepository(jdbc);
        web = MockMvcBuilders.standaloneSetup(new PersonalNoteController(notes))
                .setControllerAdvice(new GlobalExceptionHandler()).build();
    }

    @Test
    void personalNotesStayWithTheRequestOwner() throws Exception {
        long uid = Math.abs(System.nanoTime()) + 1;
        var owner = new CurrentUser(uid, "learner-a", null);
        var peer = new CurrentUser(uid + 1, "learner-b", null);
        web.perform(post(NOTES).requestAttr(CurrentUser.ATTRIBUTE, owner).contentType(APPLICATION_JSON).content(EXAMPLE))
                .andExpect(status().isCreated()).andExpect(jsonPath("$.title").value("订单对账"));
        long id = notes.list(uid, Long.MAX_VALUE).items().getFirst().id();

        web.perform(get(NOTES).requestAttr(CurrentUser.ATTRIBUTE, owner))
                .andExpect(status().isOk()).andExpect(header().string("Cache-Control", "no-store"))
                .andExpect(jsonPath("$.items[0].title").value("订单对账"));
        web.perform(get(NOTES).requestAttr(CurrentUser.ATTRIBUTE, peer))
                .andExpect(status().isOk()).andExpect(jsonPath("$.items").isEmpty());
        web.perform(get(NOTES + "/{id}", id).requestAttr(CurrentUser.ATTRIBUTE, owner))
                .andExpect(status().isOk()).andExpect(header().string("Cache-Control", "no-store"))
                .andExpect(jsonPath("$.title").value("订单对账"));
        web.perform(get(NOTES + "/{id}", id).requestAttr(CurrentUser.ATTRIBUTE, peer))
                .andExpect(status().isNotFound());
        web.perform(put(NOTES + "/{id}", id).requestAttr(CurrentUser.ATTRIBUTE, peer)
                .contentType(APPLICATION_JSON).content(EXAMPLE))
                .andExpect(status().isNotFound());
        web.perform(delete(NOTES + "/{id}", id).requestAttr(CurrentUser.ATTRIBUTE, peer))
                .andExpect(status().isNotFound());

        web.perform(put(NOTES + "/{id}", id).requestAttr(CurrentUser.ATTRIBUTE, owner)
                .contentType(APPLICATION_JSON).content(EXAMPLE.replace("订单对账", "支付订单对账")))
                .andExpect(status().isOk()).andExpect(jsonPath("$.title").value("支付订单对账"));
        web.perform(delete(NOTES + "/{id}", id).requestAttr(CurrentUser.ATTRIBUTE, owner))
                .andExpect(status().isNoContent());
        web.perform(get(NOTES).requestAttr(CurrentUser.ATTRIBUTE, owner))
                .andExpect(status().isOk()).andExpect(jsonPath("$.items").isEmpty());
    }
}
