package org.hyvault.today;

import com.sun.net.httpserver.HttpServer;
import java.io.IOException;
import java.net.InetSocketAddress;
import java.util.*;

/** What the app may ask GitHub, and where its key goes. */
public class GitHubCheck {
    public static void main(String[] args) throws Exception {
        GitHub vault = new GitHub(GitHub.API,"sam/vault","key");
        String home = "/repos/sam/vault";
        for (String path : List.of("","/commits/main","/commits?sha=main&per_page=100&page=1","/contents/notes/a%20b...md?ref=main","/git/ref/heads/main"))
            assert vault.allowed("GET",home+path) : path;
        assert vault.allowed("POST",home+"/git/trees") && vault.allowed("POST",home+"/git/commits") && vault.allowed("POST",home+"/git/blobs");
        assert vault.allowed("PATCH",home+"/git/refs/heads/main") && vault.allowed("PUT",home+"/contents/tasks/a.md");
        for (String path : List.of("/user","/repos/sam/vault2/commits/main","/repos/sam/other","/repos/sam/vault/../other","/repos/sam/vault/contents/%2e%2E/x",
                "/repos/sam/vault/actions/runs","/repos/sam/vault/contents/a b","/repos/sam/vault/contents/a#b","/repos/sam/vault/keys","/repos/sam/vault/releases","/repos/sam/vault/contents/x\\..\\..\\..\\user","https://example.org"))
            assert !vault.allowed("GET",path) : path;
        for (String path : List.of("","/git/refs","/git/refs/heads/main","/pulls","/contents/a.md","/merges","/dispatches"))
            assert !vault.allowed("POST",home+path) : path;
        assert !vault.allowed("DELETE",home+"/contents/a.md") && !vault.allowed("PATCH",home) && !vault.allowed("PUT",home+"/topics");
        for (String path : List.of("inbox/20300514-0800-fog.md","notes/fleeting/L'été à Kyōto.md","archive/tasks/2029/a.md","handoff/20300514-0000-app-to-agent-x.md","knowledge/refused.json"))
            assert GitHub.writable(path) : path;
        for (String path : List.of("AGENTS.md",".github/workflows/x.yml",".hyvault/rules.md",".claude/settings.json","config.yaml","notes/.x.md","notes/../AGENTS.md","notes/a.sh","skills/a/SKILL.md","knowledge/graph.json","notes/a\\..\\b.md","tasks/"))
            assert !GitHub.writable(path) : path;
        assert GitHub.photo("attachments/2030/20300514-081530-ab12.jpg") && GitHub.photoRule("attachments/.gitattributes","* export-ignore\n");
        for (String path : List.of("attachments/2030/x.jpg","attachments/2030/../../20300514-081530-ab12.jpg","attachments/2030/20300514-081530-ab12.svg","notes/20300514-081530-ab12.jpg"))
            assert !GitHub.photo(path) && !GitHub.writable(path) : path;
        assert !GitHub.photoRule(".gitattributes","* export-ignore\n") && !GitHub.photoRule("attachments/.gitattributes","* filter=x\n");
        assert GitHub.isRepo("sam/my-vault") && GitHub.isRepo("s/.vault") && !GitHub.isRepo("sam/..") && !GitHub.isRepo("sam") && !GitHub.isRepo("a/b/c");

        List<String> seen = Collections.synchronizedList(new ArrayList<>());
        HttpServer server = HttpServer.create(new InetSocketAddress("127.0.0.1",0),0);
        String api = "http://127.0.0.1:"+server.getAddress().getPort(), sha = "a".repeat(40);
        String[] location = {api+"/packed"};
        server.createContext("/",exchange -> {
            String path = exchange.getRequestURI().toString();
            seen.add(path+" "+exchange.getRequestHeaders().getFirst("Authorization"));
            if (path.contains("/tarball/") || path.contains("/assets/")) {
                exchange.getResponseHeaders().add("Location",location[0]);
                exchange.sendResponseHeaders(302,-1);
            } else {
                byte[] body = path.equals("/packed") ? "files".getBytes() : exchange.getRequestBody().readAllBytes();
                exchange.sendResponseHeaders(path.contains("missing") ? 404 : 200,body.length==0 ? -1 : body.length);
                exchange.getResponseBody().write(body);
            }
            exchange.close();
        });
        server.start();
        GitHub test = new GitHub(api,"sam/vault","key");
        try (GitHub.Answer answer = test.archive(sha)) { assert answer.status==200 && answer.text(100).equals("files"); }
        assert seen.equals(List.of("/repos/sam/vault/tarball/"+sha+" Bearer key","/packed null")) : seen;
        for (String elsewhere : List.of("https://example.org/x","http://codeload.github.com/x","https://codeload.github.com.example.org/x","https://a@codeload.github.com/x")) {
            location[0] = elsewhere;
            try { test.archive(sha); throw new AssertionError(elsewhere); } catch (IOException expected) { /* refused */ }
        }
        try (GitHub.Answer answer = test.send("POST","/repos/sam/vault/git/trees","*/*","{\"é\":1}")) { assert answer.text(100).equals("{\"é\":1}"); }
        try (GitHub.Answer answer = test.send("GET","/repos/sam/vault/contents/missing.md","*/*",null)) { assert answer.status==404; }
        try { test.send("GET","/user","*/*",null); throw new AssertionError(); } catch (SecurityException expected) { /* refused */ }
        // A release is public: nobody's key goes there. The packed file may only come from GitHub.
        seen.clear();
        GitHub open = new GitHub(api,"maker/tool",null);
        try (GitHub.Answer answer = open.release()) { assert answer.status==200; }
        location[0] = api+"/packed";
        try (GitHub.Answer answer = open.asset(7)) { assert answer.text(100).equals("files"); }
        assert seen.equals(List.of("/repos/maker/tool/releases/latest null","/repos/maker/tool/releases/assets/7 null","/packed null")) : seen;
        location[0] = "https://example.org/x";
        try { open.asset(7); throw new AssertionError(); } catch (IOException expected) { /* refused */ }
        server.stop(0);
        System.out.println("GitHub access: OK");
    }
}
