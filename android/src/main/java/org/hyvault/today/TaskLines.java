package org.hyvault.today;

import java.util.List;

final class TaskLines {
    private TaskLines() {}

    static String format(List<String> rows, boolean reveal, boolean expanded) {
        if (!reveal) return "Unlock to open your dashboard";
        if (rows.isEmpty()) return "Nothing picked";
        return "•  " + String.join(expanded ? "\n•  " : "   •  ", rows);
    }
}
