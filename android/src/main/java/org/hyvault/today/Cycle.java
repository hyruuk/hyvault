package org.hyvault.today;

final class Cycle {
    final int index;
    final long due;
    Cycle(int count,int minutes,int index,long due,long now,int step) {
        long period=count>1 && minutes>=1 && minutes<=1440 ? minutes*60000L : 0;
        if (period==0) due=0;
        else if (step!=0 || due==0 || due>now+period) due=now+period;
        else if (due<=now) {
            long missed=1+(now-due)/period;
            step=(int)(missed%count);
            due+=missed*period;
        }
        this.index=Math.floorMod(index+step,Math.max(1,count));
        this.due=due;
    }
}
