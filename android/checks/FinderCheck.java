package org.hyvault.today;

import java.io.*;
import java.nio.charset.StandardCharsets;
import java.util.*;
import java.util.stream.Collectors;
import java.util.zip.GZIPOutputStream;

/** The same cases as app/test/search.test.ts, on a small archive like GitHub's. */
public class FinderCheck {
    private static final ByteArrayOutputStream tar = new ByteArrayOutputStream();

    private static void entry(String name, char kind, String content) throws IOException {
        byte[] data = content.getBytes(StandardCharsets.UTF_8), block = new byte[512], path = name.getBytes(StandardCharsets.UTF_8);
        System.arraycopy(path,0,block,0,Math.min(100,path.length));
        byte[] size = String.format("%011o",data.length).getBytes(StandardCharsets.UTF_8);
        System.arraycopy(size,0,block,124,size.length);
        block[156] = (byte)kind;
        System.arraycopy("ustar".getBytes(StandardCharsets.UTF_8),0,block,257,5);
        tar.write(block);
        tar.write(data);
        tar.write(new byte[(512-data.length%512)%512]);
    }

    private static void file(String path, String content) throws IOException {
        String full = "owner-repo-abc/"+path;
        if (full.length()>100) {
            String record = " path="+full+"\n";
            int length = record.getBytes(StandardCharsets.UTF_8).length+3;
            entry("pax",'x',length+record);
        }
        entry(full,'0',content);
    }

    private static List<String> paths(Finder finder, String query) {
        return finder.search(query).stream().map(h -> h.doc.path).collect(Collectors.toList());
    }

    public static void main(String[] args) throws IOException {
        String far = "notes/literature/"+"long ".repeat(20)+"title.md";
        entry("pax_global_header",'g',"52 comment=0123456789012345678901234567890123456789\n");
        file("notes/permanent/Bees.md","---\ntype: note\nkind: permanent\ntags: [garden-life, 'hives']\n---\nThey sleep in the **café** [[Old wall#top|garden]].\n");
        file("tasks/water.md","---\ntype: task\ntitle: \"Water the garden\" # soon\nstatus: open\nupdated: 2030-05-14T08:15\n---\n");
        file("tasks/old.md","---\ntype: task\ntitle: 'Water the garden in spring'\nstatus: done\n---\n");
        file("projects/house.md","---\ntype: project\ntitle: House\nsummary: >-\n  Rooms and\n  the garden\n---\n");
        file("briefs/20300101-morning.md","---\ntype: brief\n---\nGarden today\n");
        file("archive/tasks/2029/older.md","---\ntype: task\ntitle: Garden wall\nstatus: done\n---\n");
        file(far,"---\ntype: note\nkind: literature\n---\nSubmarines\n");
        file("knowledge/graph.json","{\"garden\":1}");
        file("README.md","garden");
        tar.write(new byte[1024]);
        ByteArrayOutputStream zipped = new ByteArrayOutputStream();
        try (OutputStream out = new GZIPOutputStream(zipped)) { tar.writeTo(out); }
        Finder all = Finder.read(new ByteArrayInputStream(zipped.toByteArray()));

        assert all.docs.size()==7 : all.docs.size();
        assert paths(all,"cafe").equals(List.of("notes/permanent/Bees.md"));
        assert paths(all,"garden").size()==6 && paths(all,"garden").get(0).equals("tasks/water.md") : paths(all,"garden");
        assert paths(all,"water garden").equals(List.of("tasks/water.md","tasks/old.md"));
        assert paths(all,"hives").equals(List.of("notes/permanent/Bees.md"));
        assert paths(all,"submarine").equals(List.of(far));
        assert paths(all,"gardne").size()==6;
        assert paths(all,"slep").equals(List.of("notes/permanent/Bees.md"));
        assert paths(all,"gardening").size()==6;
        assert paths(all,"watter gardn").equals(List.of("tasks/water.md","tasks/old.md"));
        assert paths(all,"zzzz").isEmpty() && paths(all,"cat").isEmpty() && paths(all," - ").isEmpty();
        assert Finder.distance("gardne","garden")==1 && Finder.distance("plant","planet")==1 && Finder.distance("abc","abcdef")==0;

        Finder.Hit bees = all.search("sleep zebra").get(0);
        Finder.Excerpt around = bees.excerpt();
        assert bees.close && around.text.equals("They sleep in the café garden.") && around.text.substring(around.start,around.end).equals("sleep") : around.text;
        around = all.search("garden sleep").get(0).excerpt();
        assert around.text.substring(around.start,around.end).equals("sleep");
        Finder.Doc water = all.search("water").get(0).doc;
        assert water.title.equals("Water the garden") && water.kind.equals("Task") && !all.search("water").get(0).close;
        assert all.search("water").get(0).excerpt()==null;
        assert all.recent(2).size()==2 && all.recent(2).get(0).doc==water;

        Finder.Doc plain = new Finder.Doc("notes/shells.md","Found on the beach.\n");
        assert plain.kind.equals("Note") && plain.weight==1 && plain.title.equals("shells") : plain.kind;

        // A page kept from the web can hold anything: it never blocks the search.
        long start = System.nanoTime();
        Finder.plain("[".repeat(300_000)+"![".repeat(50_000)+"[a](".repeat(50_000));
        new Finder.Doc("notes/odd.md","---\ntitle: \""+"a".repeat(100_000)+"\nsummary: a"+" ".repeat(50_000)+"b\n---\n");
        assert System.nanoTime()-start<3_000_000_000L : "slow";

        try { Finder.read(new ByteArrayInputStream(Arrays.copyOf(zipped.toByteArray(),zipped.size()/2))); assert false; }
        catch (IOException cut) { /* an interrupted download is refused */ }
    }
}
