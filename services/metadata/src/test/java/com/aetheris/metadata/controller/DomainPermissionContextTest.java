package com.aetheris.metadata.controller;
import com.aetheris.metadata.dto.SemanticVersion;
import com.aetheris.metadata.entity.BusinessDomain;
import com.aetheris.metadata.security.MetadataSecurity;
import com.aetheris.metadata.service.BusinessDomainService;
import com.fasterxml.jackson.databind.node.JsonNodeFactory;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpServletRequest;
import java.util.List;
import java.util.Map;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;
class DomainPermissionContextTest {
    @Test void idAndCodeComeFromTheSamePersistedDomain() {
        var domains=mock(BusinessDomainService.class);
        var domain=new BusinessDomain();domain.setId(5L);domain.setDomainCode("SALES");
        when(domains.get(5L)).thenReturn(domain);
        assertEquals(Map.of("domainId","5","domainCode","SALES"),new DomainPermissionContext(domains).of(5L));
        assertEquals(Map.of(),new DomainPermissionContext(domains).of(99L));
        domain.setId(9L);
        assertEquals(Map.of(),new DomainPermissionContext(domains).of(5L));
    }

    @Test void historyChecksTheVersionDomainAndOnlyUnrestrictedViewCanSeeUnboundLegacySnapshots() {
        var request = new MockHttpServletRequest();
        var security = mock(MetadataSecurity.class);
        var current = version(3, 5L);
        var previous = version(2, 2L);
        var previousAgain = version(1, 2L);
        var legacy = version(0, null);
        var versions = List.of(current, previous, previousAgain, legacy);
        when(security.require(request,"metric",7L,"view",Map.of("domainId","2")))
                .thenThrow(new MetadataSecurity.ForbiddenException("denied"));
        when(security.visibilityStrict(request,"metric","view"))
                .thenReturn(new MetadataSecurity.Scope(MetadataSecurity.ScopeMode.IDS,List.of(5L)));

        assertEquals(List.of(current), DomainPermissionContext.visibleHistory(request,security,"metric",7L,5L,
                versions,id -> Map.of("domainId", id.toString())));
        verify(security).require(request,"metric",7L,"view",Map.of("domainId","2"));
    }

    private SemanticVersion version(int number, Long domain) {
        var snapshot = JsonNodeFactory.instance.objectNode();
        if (domain != null) snapshot.put("businessDomainId",domain);
        return new SemanticVersion((long) number,number,snapshot,"teacher",null);
    }
}
