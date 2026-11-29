package com.aetheris.aiagent.controller;

import com.aetheris.aiagent.dto.ChatBiRequest;
import com.aetheris.aiagent.dto.ChatRequest;
import com.aetheris.aiagent.entity.ChatConversation;
import com.aetheris.aiagent.entity.ChatMessage;
import com.aetheris.aiagent.llm.LlmException;
import com.aetheris.aiagent.llm.LlmReply;
import com.aetheris.aiagent.service.ChatService;
import com.aetheris.aiagent.service.ChatOwner;
import com.aetheris.aiagent.service.UserRateLimiter;
import jakarta.validation.Valid;
import jakarta.servlet.http.HttpServletRequest;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * AI 对话接口。
 *
 * <p>只做协议转换：解析请求、限流、把结果映射成 HTTP 响应。会话编排与模型调用分别在
 * {@link ChatService} 与 LlmClient 里，便于单测与后续扩展工具调用循环。
 */
@RestController
@RequestMapping("/api/ai")
public class ChatController {
    private com.aetheris.aiagent.service.AiRequestExecutor requestExecutor;
    @org.springframework.beans.factory.annotation.Autowired
    public void setRequestExecutor(com.aetheris.aiagent.service.AiRequestExecutor executor){this.requestExecutor=executor;}

    private static final Logger log = LoggerFactory.getLogger(ChatController.class);
    private final ChatService chatService;
    private final UserRateLimiter rateLimiter;

    public ChatController(ChatService chatService, UserRateLimiter rateLimiter) {
        this.chatService = chatService;
        this.rateLimiter = rateLimiter;
    }

    @GetMapping("/conversations")
    public List<ChatConversation> listConversations(HttpServletRequest request) {
        return listConversations(owner(request));
    }

    /** 保留纯业务入口，供单元测试使用；HTTP 入口只能传入验签身份。 */
    public List<ChatConversation> listConversations(ChatOwner owner) {
        return chatService.listConversations(owner);
    }

    @PostMapping("/conversations")
    public ChatConversation createConversation(HttpServletRequest request) {
        return createConversation(owner(request));
    }

    public ChatConversation createConversation(ChatOwner owner) {
        return chatService.createConversation(owner);
    }

    @GetMapping("/conversations/{id}/messages")
    public ResponseEntity<List<ChatMessage>> listMessages(
            @PathVariable Long id,
            HttpServletRequest request) {
        return listMessages(id, owner(request));
    }

    public ResponseEntity<List<ChatMessage>> listMessages(Long id, ChatOwner owner) {
        List<ChatMessage> messages = chatService.listMessages(id, owner);
        return messages == null ? ResponseEntity.notFound().build() : ResponseEntity.ok(messages);
    }

    @DeleteMapping("/conversations/{id}")
    public ResponseEntity<Void> deleteConversation(
            @PathVariable Long id,
            HttpServletRequest request) {
        return deleteConversation(id, owner(request));
    }

    public ResponseEntity<Void> deleteConversation(Long id, ChatOwner owner) {
        return chatService.deleteConversation(id, owner)
                ? ResponseEntity.noContent().build()
                : ResponseEntity.notFound().build();
    }

    @PostMapping("/chat")
    public org.springframework.web.context.request.async.DeferredResult<ResponseEntity<Map<String,Object>>> chat(
            HttpServletRequest servletRequest,
            @Valid @RequestBody ChatRequest request) {
        ChatOwner actor=owner(servletRequest);
        ChatRequest snapshot = new ChatRequest(request.conversationId(), List.copyOf(request.messages()),
                request.dataMode(), request.mode(), request.context(), request.studyMaterial());
        return requestExecutor.submit(servletRequest,request.conversationId(),()->chat(actor,snapshot));
    }

    public ResponseEntity<Map<String, Object>> chat(ChatOwner owner, ChatRequest request) {
        ChatConversation conversation = chatService.findOwned(request.conversationId(), owner);
        if (conversation == null) {
            return ResponseEntity.badRequest().body(assistant("会话不存在，请刷新后重试", null));
        }

        if (!rateLimiter.tryAcquire(owner)) {
            return ResponseEntity.status(HttpStatus.TOO_MANY_REQUESTS)
                    .body(assistant("请求过于频繁，请稍后再试", request.conversationId()));
        }

        String invalidReason = chatService.validate(request.messages());
        if (invalidReason != null) {
            return ResponseEntity.badRequest().body(assistant(invalidReason, request.conversationId()));
        }

        try {
            LlmReply reply = request.isInterview()
                    ? chatService.interview(owner, conversation, request.messages(), request.context(), request.studyMaterial())
                    : chatService.chat(owner, conversation, request.messages(), request.isDataMode(),
                            request.isExpert(), request.context(), request.studyMaterial());
            Map<String, Object> body = assistant(reply.content(), request.conversationId());
            body.put("model", reply.model());
            attachUsage(body,reply);
            return ResponseEntity.ok(body);
        } catch (LlmException error) {
            log.warn("Chat failed for uid {}: {}", owner.uid(), error.kind());
            // 用户提问已落库，此处只回错误提示；刷新后用户仍能看到自己问过什么。
            return ResponseEntity.status(statusOf(error))
                    .body(assistant(error.getMessage(), request.conversationId()));
        }
    }

    /**
     * ChatBI 智能问数：单问句一次性问答，无会话状态。
     * 模型自动检索表结构并执行只读 SQL，回答含结论、口径与 SQL。
     */
    @PostMapping("/chatbi")
    public org.springframework.web.context.request.async.DeferredResult<ResponseEntity<Map<String,Object>>> chatBi(
            HttpServletRequest servletRequest,
            @Valid @RequestBody ChatBiRequest request) {
        ChatOwner actor=owner(servletRequest);
        return requestExecutor.submit(servletRequest,null,()->chatBi(actor,request));
    }

    public ResponseEntity<Map<String, Object>> chatBi(ChatOwner owner, ChatBiRequest request) {
        if (!rateLimiter.tryAcquire(owner)) {
            return ResponseEntity.status(HttpStatus.TOO_MANY_REQUESTS)
                    .body(assistant("请求过于频繁，请稍后再试", null));
        }
        try {
            LlmReply reply = chatService.chatBi(request.question());
            Map<String, Object> body = assistant(reply.content(), null);
            body.put("model", reply.model());
            attachUsage(body,reply);
            return ResponseEntity.ok(body);
        } catch (LlmException error) {
            log.warn("ChatBI failed for uid {}: {}", owner.uid(), error.kind());
            return ResponseEntity.status(statusOf(error)).body(assistant(error.getMessage(), null));
        }
    }

    private HttpStatus statusOf(LlmException error) {
        return switch (error.kind()) {
            case NOT_CONFIGURED, BALANCE -> HttpStatus.SERVICE_UNAVAILABLE;
            case RATE_LIMITED -> HttpStatus.TOO_MANY_REQUESTS;
            case UNAVAILABLE, UNKNOWN -> HttpStatus.BAD_GATEWAY;
        };
    }
    private void attachUsage(Map<String,Object> body,LlmReply reply) {
        Map<String,Object> usage=new LinkedHashMap<>();
        usage.put("inputUnits",reply.promptTokens());usage.put("outputUnits",reply.outputTokens());
        usage.put("basis",reply.usageBasis());
        if(reply.estimatedCost()!=null)usage.put("estimatedCost",reply.estimatedCost());
        body.put("usage",usage);
    }

    private ChatOwner owner(HttpServletRequest request) {
        return ChatOwner.from(com.aetheris.security.servlet.TrustedUser.require(request));
    }

    /** 用可变 Map 以便按需补充 model 字段；Map.of 不允许后续 put。 */
    private Map<String, Object> assistant(String content, Long conversationId) {
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("role", "assistant");
        body.put("content", content);
        if (conversationId != null) {
            body.put("conversationId", conversationId);
        }
        return body;
    }
}
