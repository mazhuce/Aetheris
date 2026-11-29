package com.aetheris.learning.service;

import com.aetheris.learning.model.LearningModels;
import com.aetheris.learning.repository.LearningRepository;
import com.aetheris.learning.support.Json;
import org.springframework.stereotype.Service;

import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;

/** 学习进度与凭证：技能雷达来自真实提交，不单独维护一份“看起来很好看”的统计。 */
@Service
public class ProgressService {

    private final LearningRepository repository;

    public ProgressService(LearningRepository repository) {
        this.repository = repository;
    }

    public LearningModels.ProgressView progress(long uid) {
        Map<String, List<String>> skillsByLab = repository.allLabSkills();
        Map<String, LearningRepository.SkillRow> skillRows = new LinkedHashMap<>();
        Map<String, Set<String>> labsBySkill = new HashMap<>();
        Map<String, Integer> passedScores = new HashMap<>();
        Set<String> publishedLabs = new HashSet<>();
        for (LearningRepository.PathRow path : repository.listPaths()) {
            var attempts = repository.bestAttempts(uid, path.code());
            for (LearningRepository.SkillRow skill : repository.listSkills(path.code())) {
                skillRows.putIfAbsent(skill.code(), skill);
            }
            for (LearningModels.LabRecord lab : repository.listLabs(path.code())) {
                publishedLabs.add(lab.code());
                for (String skill : skillsByLab.getOrDefault(lab.code(), List.of())) {
                    labsBySkill.computeIfAbsent(skill, ignored -> new HashSet<>()).add(lab.code());
                }
                var attempt = attempts.get(lab.code());
                if (attempt != null && attempt.passed()) {
                    passedScores.merge(lab.code(), attempt.bestScore(), Math::max);
                }
            }
        }
        List<LearningModels.SkillView> skills = skillRows.values().stream().map(skill -> {
            Set<String> related = labsBySkill.getOrDefault(skill.code(), Set.of());
            var scores = related.stream().filter(passedScores::containsKey).map(passedScores::get).toList();
            int best = scores.stream().mapToInt(Integer::intValue).max().orElse(0);
            return new LearningModels.SkillView(skill.code(), skill.title(), skill.level(),
                    Json.readStringList(skill.knowledgePointsJson()), skill.outcome(), related.size(), scores.size(), best);
        }).toList();
        int completed = passedScores.size();
        int total = publishedLabs.size();
        int percent = total == 0 ? 0 : Math.round(completed * 100f / total);
        int average = (int) Math.round(passedScores.values().stream().mapToInt(Integer::intValue).average().orElse(0));
        return new LearningModels.ProgressView(completed, total, percent, average, skills, repository.listCredentials(uid));
    }

    public void recordAttempt(long uid, String labCode, int score, boolean passed) {
        for (String skill : repository.skillsOfLab(labCode)) {
            repository.upsertProgress(uid, skill, passed ? "passed" : "in_progress", score, labCode);
        }
    }

    /** 路径内全部任务通过后发放一次结业凭证；同一路径重复调用不会重复发证。 */
    public void issueIfEligible(long uid, String pathCode, String pathTitle) {
        if (repository.hasCredential(uid, "PATH_COMPLETION", pathCode)) return;
        var attempts = repository.bestAttempts(uid, pathCode);
        List<LearningModels.LabRecord> labs = repository.listLabs(pathCode);
        if (labs.isEmpty()) return;
        boolean allPassed = labs.stream().allMatch(lab -> attempts.containsKey(lab.code()) && attempts.get(lab.code()).passed());
        if (!allPassed) return;
        int average = (int) Math.round(labs.stream().map(lab -> attempts.get(lab.code()))
                .mapToInt(LearningRepository.AttemptRow::bestScore)
                .average().orElse(0));
        repository.insertCredential(uid, "PATH_COMPLETION", pathTitle + " 结业证明",
                Json.write(Map.of("pathCode", pathCode, "labs", labs.size(), "averageScore", average,
                        "issuedAt", java.time.Instant.now().toString())));
    }

    public List<LearningModels.CredentialView> credentials(long uid) {
        return repository.listCredentials(uid);
    }
}
