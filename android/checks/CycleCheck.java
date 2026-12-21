package org.hyvault.today;

public class CycleCheck {
    public static void main(String[] args) {
        Cycle initial=new Cycle(3,1,0,0,100,0);
        assert initial.index==0 && initial.due==60100;
        Cycle previous=new Cycle(3,1,0,initial.due,200,-1);
        assert previous.index==2 && previous.due==60200;
        Cycle sync=new Cycle(3,1,2,previous.due,350,0);
        assert sync.index==2 && sync.due==60200;
        assert new Cycle(3,1,2,sync.due,60200,0).index==0;
        assert new Cycle(3,1,2,sync.due,120200,0).index==1;
        assert new Cycle(3,0,2,sync.due,120200,1).index==0;
        assert new Cycle(1,1,0,0,100,1).due==0;
        assert new Cycle(0,1,0,0,100,1).index==0;
    }
}
