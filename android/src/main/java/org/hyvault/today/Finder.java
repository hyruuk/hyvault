package org.hyvault.today;

import java.io.*;
import java.nio.charset.StandardCharsets;
import java.text.Normalizer;
import java.util.*;
import java.util.regex.*;
import java.util.zip.GZIPInputStream;

/** Search in a copy of the vault, with the rules of the dashboard (app/src/lib/search.ts and everything.ts). No Android here. */
final class Finder {
    private static final Set<String> FOLDERS = Set.of("inbox","tasks","projects","notes","admin","journal","watches","handoff","briefs","archive");
    private static final int MOST_BYTES = 256 << 20;
    /** A longer file is not searched. */
    private static final int MOST_TEXT = 2 << 20;

    static class TooLarge extends IOException {}

    static final class Doc {
        final String path, title, kind, date, raw, t, tags, body;
        final double weight;
        final Set<String> words = new HashSet<>();

        Doc(String path, String text) {
            Matcher header = HEADER.matcher(text);
            Map<String,String> fm = header.find() ? fields(header.group(1)) : Map.of();
            String type = fm.getOrDefault("type",FOLDER_TYPES.getOrDefault(path.split("/")[0],"")), name = path.substring(path.lastIndexOf('/')+1).replaceFirst("\\.md$","");
            this.path = path;
            title = type.equals("note") ? name : fm.getOrDefault("title",fm.getOrDefault("subject",name));
            kind = type.equals("note") ? NOTES.getOrDefault(fm.getOrDefault("kind",""),"Note") : TYPES.getOrDefault(type,"Other");
            date = fm.getOrDefault("updated",fm.getOrDefault("date",fm.getOrDefault("created","")));
            String status = fm.getOrDefault("status","");
            weight = path.startsWith("archive/") ? .3 : !MAIN.contains(type) ? .5
                : type.equals("task") && (status.equals("done") || status.equals("dropped")) ? .6 : 1;
            String summary = fm.get("summary"), rest = header.reset().find() ? text.substring(header.end()) : text;
            raw = plain((summary==null ? "" : summary+"\n\n")+rest);
            t = fold(title);
            tags = fold(fm.getOrDefault("tags",""));
            body = fold(raw);
            for (String word : terms(t+" "+tags+" "+body)) if (word.length()>2) words.add(word);
        }
    }

    static final class Hit {
        final Doc doc;
        final boolean close;
        final double score;
        private final int missing;
        private final List<String> seen;
        private Excerpt around;
        private boolean looked;

        Hit(Doc doc, double score, int missing, boolean close, List<String> seen) {
            this.doc = doc; this.score = score; this.missing = missing; this.close = close; this.seen = seen;
        }

        /** The text around the first word found, or nothing when it is only in the title or the tags. */
        Excerpt excerpt() {
            if (!looked) { around = look(); looked = true; }
            return around;
        }

        private Excerpt look() {
            int at = -1, length = 0;
            for (String word : seen) {
                int i = doc.body.indexOf(word);
                if (i>=0 && (at<0 || i<at)) { at = i; length = word.length(); }
            }
            if (at<0) return null;
            // from a place in the folded text to the same place in the text
            int from = -1, to = doc.raw.length();
            for (int i=0, folded=0; i<doc.raw.length(); i++) {
                folded += fold(doc.raw.substring(i,i+1)).length();
                if (from<0 && folded>at) from = i;
                if (folded>=at+length) { to = i+1; break; }
            }
            if (from<0) return null;
            int start = Math.max(0,from-40), end = Math.min(doc.raw.length(),to+90);
            if (start>0) { int space = doc.raw.indexOf(' ',start); if (space>=0 && space<from) start = space+1; }
            if (end<doc.raw.length()) { int space = doc.raw.lastIndexOf(' ',end); if (space>to) end = space; }
            String before = (start>0 ? "…" : "")+one(doc.raw.substring(start,from)), found = one(doc.raw.substring(from,to));
            return new Excerpt(before+found+one(doc.raw.substring(to,end))+(end<doc.raw.length() ? "…" : ""),before.length(),before.length()+found.length());
        }
    }

    static final class Excerpt {
        final String text;
        final int start, end;
        Excerpt(String text, int start, int end) { this.text = text; this.start = start; this.end = end; }
    }

    final List<Doc> docs;
    private final Set<String> words = new HashSet<>();

    Finder(List<Doc> docs) {
        this.docs = docs;
        for (Doc doc : docs) words.addAll(doc.words);
    }

    // ---------------------------------------------------------------- the files

    private static final Pattern HEADER = Pattern.compile("\\A\\uFEFF?---[ \\t]*\\r?\\n(.*?\\n)??---[ \\t]*(?:\\r?\\n|\\z)",Pattern.DOTALL);
    private static final Pattern FIELD = Pattern.compile("^([a-z][a-z0-9_]*):[ \\t]*(.*)$");
    private static final Set<String> MAIN = Set.of("note","task","project","journal");
    /** As in app/shared/paths.ts, for a file that does not say. */
    private static final Map<String,String> FOLDER_TYPES = Map.of("inbox","capture","tasks","task","projects","project","notes","note",
        "admin","note","journal","journal","watches","watch","handoff","handoff","briefs","brief");
    private static final Map<String,String> TYPES = Map.of("task","Task","project","Project","journal","Journal","brief","Brief",
        "handoff","Message","watch","Watch","capture","Capture");
    private static final Map<String,String> NOTES = Map.of("fleeting","Idea","permanent","Permanent note","literature","Reading note",
        "draft","Draft","personal","Personal","reference","Reference");

    /** The fields of a header, as text. A list or a text on several lines is joined with spaces. */
    private static Map<String,String> fields(String header) {
        Map<String,String> out = new HashMap<>();
        String key = null;
        if (header==null) return out;
        for (String line : header.split("\\r?\\n")) {
            Matcher field = FIELD.matcher(line);
            if (field.matches()) {
                key = field.group(1);
                String value = field.group(2).trim();
                if (value.matches("[|>][-+0-9]*")) value = "";
                else if (quoted(value,'"')) value = value.substring(1,close(value,'"')).replace("\\\"","\"").replace("\\\\","\\");
                else if (quoted(value,'\'')) value = value.substring(1,close(value,'\'')).replace("''","'");
                else value = value.replaceFirst("(?:^|\\s)#.*$","").trim();
                if (!value.isEmpty()) out.put(key,value);
            } else if (key!=null && line.matches("\\s+\\S.*|- .*")) {
                out.merge(key,line.trim().replaceFirst("^- +",""),(a,b) -> a+" "+b);
            }
        }
        return out;
    }

    private static boolean quoted(String value, char quote) {
        return value.indexOf(quote)==0 && close(value,quote)<value.length();
    }

    private static int close(String value, char quote) {
        for (int i=1;i<value.length();i++) {
            if (quote=='"' && value.charAt(i)=='\\') { i++; continue; }
            if (value.charAt(i)!=quote) continue;
            if (quote=='\'' && i+1<value.length() && value.charAt(i+1)=='\'') { i++; continue; }
            return i;
        }
        return value.length();
    }

    /** The Markdown files of a GitHub archive (tar.gz), as in app/functions/lib/tar.ts. */
    static Finder read(InputStream archive) throws IOException {
        List<Doc> docs = new ArrayList<>();
        try (DataInputStream in = new DataInputStream(new BufferedInputStream(new GZIPInputStream(archive),1<<16))) {
            byte[] block = new byte[512];
            String longer = null;
            long total = 0;
            while (true) {
                in.readFully(block);
                if (block[0]==0) break;
                String size = text(block,124,12).trim();
                long bytes = size.isEmpty() ? 0 : Long.parseLong(size,8);
                total += bytes+512;
                if (bytes<0 || total>MOST_BYTES) throw new TooLarge();
                char kind = (char)block[156];
                String prefix = text(block,257,5).equals("ustar") ? text(block,345,155) : "", name = text(block,0,100);
                String path = longer!=null ? longer : prefix.isEmpty() ? name : prefix+"/"+name;
                path = path.substring(path.indexOf('/')+1);
                boolean wanted = bytes<=MOST_TEXT && (kind=='0' || kind==0) && path.endsWith(".md") && path.indexOf('/')>0
                    && FOLDERS.contains(path.substring(0,path.indexOf('/')));
                if (wanted || (kind=='x' || kind=='L') && bytes<=MOST_TEXT) {
                    byte[] data = new byte[(int)bytes];
                    in.readFully(data);
                    if (kind=='x') longer = paxPath(data);
                    else if (kind=='L') longer = text(data,0,data.length);
                    else docs.add(new Doc(path,new String(data,StandardCharsets.UTF_8)));
                } else skip(in,bytes);
                skip(in,(512-bytes%512)%512);
                if (kind!='x' && kind!='L' && kind!='g') longer = null;
            }
        } catch (NumberFormatException wrong) { throw new IOException(wrong); }
        return new Finder(docs);
    }

    private static void skip(DataInputStream in, long bytes) throws IOException {
        while (bytes>0) {
            int done = in.skipBytes((int)Math.min(bytes,1<<20));
            if (done==0) { in.readByte(); done = 1; }
            bytes -= done;
        }
    }

    private static String text(byte[] block, int from, int length) {
        int end = from;
        while (end<from+length && block[end]!=0) end++;
        return new String(block,from,end-from,StandardCharsets.UTF_8);
    }

    /** Records "<length> <key>=<value>\n", where the length counts bytes. */
    private static String paxPath(byte[] data) {
        String path = null;
        for (int at=0; at<data.length; ) {
            int space = at;
            while (space<data.length && data[space]!=' ') space++;
            int length = Integer.parseInt(new String(data,at,space-at,StandardCharsets.UTF_8));
            if (length<=space-at+1 || at+length>data.length) break;
            String record = new String(data,space+1,at+length-space-2,StandardCharsets.UTF_8);
            if (record.startsWith("path=")) path = record.substring(5);
            at += length;
        }
        return path;
    }

    // ---------------------------------------------------------------- words

    private static final Pattern MARKS = Pattern.compile("[\\u0300-\\u036f]"), SPLIT = Pattern.compile("[^\\p{L}\\p{N}]+");

    static String fold(String text) {
        boolean ascii = true;
        for (int i=0; ascii && i<text.length(); i++) ascii = text.charAt(i)<128;
        if (ascii) return text.toLowerCase(Locale.ROOT);
        return MARKS.matcher(Normalizer.normalize(text,Normalizer.Form.NFD)).replaceAll("").toLowerCase(Locale.ROOT)
            .replace("œ","oe").replace("æ","ae").replace("ß","ss").replace('’','\'').replace('‘','\'').replace('ʼ','\'')
            .replace('“','"').replace('”','"').replace('«','"').replace('»','"');
    }

    private static final Pattern WIKI = Pattern.compile("\\[\\[([^\\[\\]|\\n]+?)(?:\\|([^\\[\\]\\n]+))?\\]\\]");

    static String plain(String markdown) {
        Matcher link = WIKI.matcher(markdown);
        StringBuffer text = new StringBuffer(); // Matcher takes a StringBuilder only from Android 14
        while (link.find()) link.appendReplacement(text,Matcher.quoteReplacement(link.group(2)!=null ? link.group(2) : link.group(1).replaceFirst("#.*$","")));
        link.appendTail(text);
        return text.toString().replaceAll("!\\[[^\\[\\]]{0,1000}\\]\\([^)\\n]{0,2000}\\)","").replaceAll("\\[([^\\[\\]]{1,1000})\\]\\([^)\\n]{1,2000}\\)","$1")
            .replaceAll("(?m)^\\s{0,3}(#+|>|[-*+]|\\d+\\.)\\s+","").replaceAll("[*_`~]+","").replaceAll("[ \\t]+"," ").trim();
    }

    private static String one(String text) { return text.replaceAll("\\s+"," "); }

    static List<String> terms(String text) {
        List<String> out = new ArrayList<>();
        for (String word : SPLIT.split(fold(text))) if (!word.isEmpty()) out.add(word);
        return out;
    }

    private static List<String> variants(String term) {
        List<String> out = new ArrayList<>(List.of(term));
        int n = term.length();
        if (n>3 && (term.endsWith("s") || term.endsWith("x"))) out.add(term.substring(0,n-1));
        if (n>4 && term.endsWith("es")) out.add(term.substring(0,n-2));
        if (n>4 && term.endsWith("ies")) out.add(term.substring(0,n-3)+"y");
        return out;
    }

    /** Edits between a term and the closest beginning of a word. */
    static int distance(String term, String word) {
        int width = word.length()+1;
        int[] before = new int[width], last = new int[width], row = new int[width];
        for (int j=0;j<width;j++) last[j] = j;
        for (int i=1;i<=term.length();i++) {
            row[0] = i;
            for (int j=1;j<width;j++) {
                boolean same = term.charAt(i-1)==word.charAt(j-1);
                row[j] = Math.min(Math.min(last[j],row[j-1])+1,last[j-1]+(same ? 0 : 1));
                if (!same && i>1 && j>1 && term.charAt(i-1)==word.charAt(j-2) && term.charAt(i-2)==word.charAt(j-1)) row[j] = Math.min(row[j],before[j-2]+1);
            }
            int[] free = before; before = last; last = row; row = free;
        }
        int least = last[0];
        for (int d : last) least = Math.min(least,d);
        return least;
    }

    private Map<String,Integer> close(String term) {
        Map<String,Integer> out = new HashMap<>();
        if (term.length()<4 || term.matches("\\d+")) return out;
        int most = term.length()<8 ? 1 : 2, family = Math.max(5,(term.length()*2+2)/3);
        String start = term.substring(0,Math.min(family,term.length()));
        for (String word : words) {
            if (term.length()>=family && word.startsWith(start)) { out.put(word,1); continue; }
            if (word.length()<term.length()-most) continue;
            int missing = 0;
            for (int i=0; i<term.length() && missing<=most; i++) if (word.indexOf(term.charAt(i))<0) missing++;
            if (missing>most) continue;
            int edits = distance(term,word);
            if (edits<=most) out.put(word,edits);
        }
        return out;
    }

    private static double exact(Doc d, String word) {
        double s = 0;
        int inTitle = d.t.indexOf(word);
        if (inTitle>=0) s += inTitle==0 || !Character.isLetterOrDigit(d.t.charAt(inTitle-1)) ? 12 : 8;
        if (d.tags.contains(word)) s += 6;
        int n = 0;
        for (int i=d.body.indexOf(word); i>=0 && n<5; i=d.body.indexOf(word,i+word.length())) n++;
        return n>0 ? s+1+n : s;
    }

    // ---------------------------------------------------------------- the search

    List<Hit> search(String query) {
        List<String> terms = terms(query);
        List<Hit> found = new ArrayList<>();
        if (terms.isEmpty()) return found;
        List<List<String>> as = new ArrayList<>();
        List<Map<String,Integer>> near = new ArrayList<>();
        for (String term : terms) { as.add(variants(term)); near.add(close(term)); }
        int least = Integer.MAX_VALUE;
        for (Doc d : docs) {
            double score = 0;
            int missing = 0;
            boolean close = false;
            List<String> seen = new ArrayList<>();
            for (int i=0;i<terms.size();i++) {
                double best = 0;
                for (String word : as.get(i)) best = Math.max(best,exact(d,word));
                if (best>0) seen.addAll(as.get(i));
                else {
                    close = true;
                    for (Map.Entry<String,Integer> word : near.get(i).entrySet()) if (d.words.contains(word.getKey())) {
                        seen.add(word.getKey());
                        best = Math.max(best,exact(d,word.getKey())/(2+2*word.getValue()));
                    }
                    if (best==0) missing++;
                }
                score += best;
            }
            if (missing==terms.size()) continue;
            least = Math.min(least,missing);
            found.add(new Hit(d,score*d.weight,missing,close,seen));
        }
        int fewest = least;
        found.removeIf(h -> h.missing>fewest);
        found.sort(Comparator.comparing((Hit h) -> h.close).thenComparing(h -> -h.score)
            .thenComparing(h -> h.doc.date,Comparator.reverseOrder()).thenComparing(h -> h.doc.title));
        return found;
    }

    /** What changed last, before anything is typed. */
    List<Hit> recent(int most) {
        List<Hit> out = new ArrayList<>();
        for (Doc d : docs) if (d.weight>.5) out.add(new Hit(d,0,0,false,List.of()));
        out.sort(Comparator.comparing((Hit h) -> h.doc.date).reversed());
        return out.subList(0,Math.min(most,out.size()));
    }
}
