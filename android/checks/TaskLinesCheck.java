package org.hyvault.today;

import java.util.List;

// Run with javac and java -ea as documented in MOBILE.md.
public final class TaskLinesCheck {
    public static void main(String[] args) {
        var tasks = List.of("Plan", "Read", "Write");
        assert TaskLines.format(tasks,true,false).equals("•  Plan   •  Read   •  Write");
        assert TaskLines.format(tasks,true,true).equals("•  Plan\n•  Read\n•  Write");
        assert TaskLines.format(List.of("One"),true,true).equals("•  One");
        assert TaskLines.format(List.of(),true,true).equals("Nothing picked");
        for (boolean expanded : List.of(true,false)) {
            assert TaskLines.format(tasks,false,expanded).equals("Unlock to open your dashboard");
        }
    }
}
