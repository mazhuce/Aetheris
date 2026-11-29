package com.aetheris.aiagent.controller;

import com.aetheris.aiagent.service.ChatOwner;
import com.aetheris.aiagent.service.UserRateLimiter;
import com.aetheris.security.servlet.TrustedUser;
import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.CacheControl;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.io.IOException;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.util.Map;

@RestController
@RequestMapping("/api/ai/interview")
public class InterviewSpeechController {
    private static final int MAX_WAV_BYTES = 16_000 * 60 * 2 + 44;
    private static final Duration INFERENCE_TIMEOUT = Duration.ofSeconds(45);
    private final URI speechService;
    private final ObjectMapper mapper;
    private final UserRateLimiter limiter;
    private final HttpClient client = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(2)).build();

    public InterviewSpeechController(@Value("${AETHERIS_INTERVIEW_SPEECH_URL:http://localhost:8078}") URI speechService,
                                     ObjectMapper mapper, UserRateLimiter limiter) {
        this.speechService = speechService;
        this.mapper = mapper;
        this.limiter = limiter;
    }

    @GetMapping("/speech")
    public ResponseEntity<Map<String, Boolean>> availability() {
        boolean ready = relay(HttpRequest.newBuilder(speechService.resolve("/health"))
                .timeout(Duration.ofSeconds(2)).GET().build()).getStatusCode().is2xxSuccessful();
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(Map.of("available", ready));
    }

    @PostMapping(value = "/speech", consumes = MediaType.APPLICATION_JSON_VALUE)
    public ResponseEntity<byte[]> speech(@Valid @RequestBody SpeechInput input, HttpServletRequest request)
            throws IOException {
        if (!allowed(request)) return ResponseEntity.status(429).build();
        return post("/speech", "application/json",
                mapper.writeValueAsBytes(Map.of("text", input.text(), "tone", input.tone() == null ? "neutral" : input.tone())));
    }

    @PostMapping(value = "/transcribe", consumes = "audio/wav")
    public ResponseEntity<byte[]> transcribe(HttpServletRequest request) throws IOException {
        if (!allowed(request)) return ResponseEntity.status(429).build();
        if (request.getContentLengthLong() > MAX_WAV_BYTES) return ResponseEntity.status(413).build();
        byte[] body = request.getInputStream().readNBytes(MAX_WAV_BYTES + 1);
        if (body.length > MAX_WAV_BYTES) return ResponseEntity.status(413).build();
        return post("/transcribe", "audio/wav", body);
    }

    private boolean allowed(HttpServletRequest request) {
        return limiter.tryAcquire(ChatOwner.from(TrustedUser.require(request)));
    }

    private ResponseEntity<byte[]> post(String path, String contentType, byte[] body) {
        return relay(HttpRequest.newBuilder(speechService.resolve(path)).timeout(INFERENCE_TIMEOUT)
                .header("Content-Type", contentType).POST(HttpRequest.BodyPublishers.ofByteArray(body)).build());
    }

    private ResponseEntity<byte[]> relay(HttpRequest request) {
        try {
            HttpResponse<byte[]> response = client.send(request, HttpResponse.BodyHandlers.ofByteArray());
            return ResponseEntity.status(response.statusCode()).cacheControl(CacheControl.noStore())
                    .contentType(MediaType.APPLICATION_JSON).body(response.body());
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            return ResponseEntity.status(503).build();
        } catch (IOException e) {
            return ResponseEntity.status(503).build();
        }
    }

    public record SpeechInput(@NotBlank @Size(max = 320) String text,
                              @Pattern(regexp = "question|feedback|neutral") String tone) {}
}
