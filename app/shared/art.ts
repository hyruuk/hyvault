// Display statistics only. No project names, note IDs or titles leave the renderer.
export interface ArtData {
  projects: number[];
  themes: number[];
  days: number[];
  upcoming: number[];
  idea: number;
  branches: number[];
}

type View = 'garden' | 'universe' | 'heatmap' | 'orbits' | 'tide' | 'idea' | 'tree';
const tau = Math.PI * 2;
const rise = (n: number) => n / (3 + n);

export function art(view: View, data: ArtData): number[][] {
  const commands: number[][] = [];
  const draw = (color: number, ...coords: number[]) => {
    commands.push([color, ...coords.map(v => Math.max(0, Math.min(360, Math.round(v))))]);
  };
  const glow = (x: number, y: number, r: number) => {
    draw(11, x, y, r * 1.8);
    draw(10, x, y, r * 1.32);
    draw(0, x, y, r);
  };
  const stars = (count: number, seed = 0) => {
    for (let i = 0; i < count; i++) {
      const x = 14 + (i * 139 + seed) % 333;
      const y = 6 + (i * i * 7 + i * 23 + seed) % 79;
      draw(i % 4 === 0 ? 9 : 11, x, y, 1);
    }
  };
  const leaf = (c: number, x: number, y: number, dx: number, dy: number) => {
    // Two asymmetric curves share a pointed tip and a narrow base.
    draw(c, x,y, x+dx*.6,y, x+dx*.9,y+dy*.5, x+dx,y+dy,
      x+dx*.2,y+dy*.9, x,y+dy*.25, x,y);
  };

  switch (view) {
    case 'garden': {
      glow(283, 27, 11);
      draw(13, 0,74, 77,92, 83,42, 170,65, 243,87, 282,54, 360,62, 360,115, 0,115, 0,108);
      draw(12, 0,77, 95,58, 153,96, 238,81, 303,67, 315,85, 360,81, 360,114, 0,114, 0,108);
      draw(7, 0,89, 105,82, 227,96, 360,86, 1);
      const plants = data.projects.slice(0,12);
      plants.forEach((value,i) => {
        const x = 180 + (i-(plants.length-1)/2) * Math.min(62,320/plants.length);
        const tilt = Math.sin(i*17+2)*4;
        const height = 14 + rise(value)*52;
        const tip = 89-height;
        const c = i%3 === 1 ? 4 : 1;
        draw(c, x,89, x-tilt,77, x+tilt,tip+10, x+tilt,tip, 1);
        // Attach each leaf to the actual cubic stem.
        const leaves=2+Math.min(value,2);
        for (let j=0; j<leaves; j++) {
          const t = (j+1)/(leaves+1.6), u=1-t;
          const sx=x+tilt*(-3*u*u*t+3*u*t*t+t*t*t);
          const sy=89*u*u*u+3*77*u*u*t+3*(tip+10)*u*t*t+tip*t*t*t;
          leaf(j%2 ? c : c+5, sx,sy,(j%2 ? 1 : -1)*(13-t*5),-Math.min(10,height*.32));
        }
        const cx=x+tilt;
        if (value) {
          // A flower opens after the first completion. The petals share a centre.
          for (let k=0;k<5;k++) {
            const a=k*tau/5-Math.PI/2, r=6+4*rise(value);
            const dx=r*Math.cos(a), dy=r*Math.sin(a);
            draw(k%2 ? c : c+5, cx,tip,
              cx+dx*.6-dy*.54,tip+dy*.6+dx*.54, cx+dx-dy*.28,tip+dy+dx*.28, cx+dx,tip+dy,
              cx+dx+dy*.28,tip+dy-dx*.28, cx+dx*.6+dy*.54,tip+dy*.6-dx*.54, cx,tip);
          }
          draw(10,cx,tip,4);
          draw(0,cx,tip,2);
        } else {
          leaf(6,cx,tip,3,-6);
          leaf(1,cx,tip,-2,-5);
        }
        draw(12,x,93,13,2,0);
      });
      break;
    }
    case 'universe': {
      stars(24);
      const groups = data.themes.slice(0,8);
      const span = Math.min(115,320/groups.length);
      groups.forEach((count,i) => {
        const cx = 180 + (i-(groups.length-1)/2)*span;
        const cy = groups.length === 1 ? 54 : 54 + (i%2 ? 16 : -16);
        const radius = 11 + Math.min(24,span*.48)*rise(count);
        const tilt = (i%2 ? 1 : -1)*.52;
        const angle = tilt*360/tau;
        draw(14,cx,cy,radius+4,radius*.45,angle<0 ? angle+180 : angle);
        // Two spiral arms, with one point per note up to the sample limit.
        for (let j=0; j<Math.min(15,count); j++) {
          const t = (j+1)/Math.min(15,count);
          const a = i + t*4.4 + (j%2)*Math.PI;
          const dx = radius*t*Math.cos(a), dy = .55*radius*t*Math.sin(a);
          draw(j%3 ? 9 : 1, cx+dx*Math.cos(tilt)-dy*Math.sin(tilt),
            cy+dx*Math.sin(tilt)+dy*Math.cos(tilt), j%4 ? 1 : 2);
        }
        glow(cx,cy,2+rise(count)*2);
      });
      break;
    }
    case 'heatmap': {
      const days = data.days.slice(-90);
      for (let i=0; i<90; i++) {
        const n = days[i+days.length-90] || 0;
        const x = 27 + (i%18)*18, y = 18 + Math.floor(i/18)*18;
        if (n>0) draw(n>3 ? 10 : 11, x,y,7);
        draw(n===0 ? 7 : n===1 ? 2 : n<4 ? 1 : 0, x,y,n ? Math.min(5,n+1) : 1);
        if (i===89) draw(0,x,y,8,8,0);
      }
      break;
    }
    case 'orbits': {
      stars(17);
      glow(180,54,9);
      const planets = data.projects.slice(0,8);
      planets.forEach((n,i) => {
        const t = (i+1)/planets.length;
        const rx = 22+t*138, ry = 10+t*31;
        const angle = i*2.4+.42;
        const x = 180 + Math.cos(angle)*rx, y = 54 + Math.sin(angle)*ry;
        draw(i%2 ? 14 : 11,180,54,rx,ry,0);
        const r = 2+5*rise(n);
        draw(11,x,y,r+3);
        draw(i%2 ? 4 : 1,x,y,r);
        if (n>=3) draw(5,x,y,r+4,2,157);
      });
      break;
    }
    case 'tide': {
      glow(260,25,11);
      const days = Array.from({length:14},(_,i)=>data.upcoming[i] || 0);
      const peak = Math.max(3,...days);
      // Each successive contour is a quieter echo of the same two weeks.
      for (let j=0;j<6;j++) {
        const y = (i:number) => 69+j*6 - 50*(1-j*.15)*days[i]/peak;
        const path = [11,y(0)];
        for (let i=0;i<13;i++) {
          const x = 11+i*26;
          const segment = [x+12,y(i), x+14,y(i+1), x+26,y(i+1)];
          draw([1,6,12,14,9,14][j], x,y(i), ...segment,1);
          path.push(...segment);
        }
        if (!j) {
          draw(13,...path,349,96,349,108,349,108,349,108,11,108,11,108);
          days.forEach((n,i) => draw(n ? 0 : 6, 11+i*26,y(i),n ? 2 : 1));
        }
      }
      break;
    }
    case 'idea': {
      const seed = Math.abs(data.idea)%7919;
      stars(22,seed);
      const sunX = 54+seed%244;
      glow(sunX,19+(seed%17),10);
      draw(7, 0,69, 92,65, 238,73, 360,68, 1);
      const x = sunX>180 ? 108 : 252, side = x===108 ? 1 : -1;
      const bubble = {x:x+side*127, y:78, rx:66, ry:21};
      const caught = seed || data.idea;
      for (let i=0;i<5;i++) {
        const at = sunX+Math.sin(seed+i*4)*6, y = 73+i*6;
        // The bubble floats in front of the reflection of the sun.
        if (caught && Math.abs(at-bubble.x)<bubble.rx+14 && y<bubble.y+bubble.ry+2) continue;
        draw(10,at-14+i*2,y,at+14-i*2,y);
      }
      if (caught) {
        // A folded paper boat, turning up again on a quiet lake.
        // Hull bottom is at y=86.75. Even the widest wake stays below the horizon.
        draw(1,x-27,77, x-9,81, x+9,81, x+27,77, x+13,90, x-13,90, x-27,77);
        draw(4,x-14,78, x-14,78, x,59, x,59, x,59, x,80, x,80);
        draw(7,x+2,62, x+2,62, x+16,78, x+16,78, x+16,78, x+2,80, x+2,80);
        // The rod, then its line, down to the bubble that holds the note's name.
        draw(1,x+side*9,79, x+side*18,62, x+side*30,50, x+side*50,48, 1);
        const {rx,ry} = bubble, k = .5523, cx = bubble.x, cy = bubble.y;
        draw(6,x+side*50,48, x+side*52,56, x+side*66,58, x+side*80,63, 1);
        draw(3,cx-rx,cy, cx-rx,cy-ry*k, cx-rx*k,cy-ry, cx,cy-ry, cx+rx*k,cy-ry, cx+rx,cy-ry*k, cx+rx,cy,
          cx+rx,cy+ry*k, cx+rx*k,cy+ry, cx,cy+ry, cx-rx*k,cy+ry, cx-rx,cy+ry*k, cx-rx,cy);
        for (const [a,b] of [[-1,-1],[1,-1],[1,1],[-1,1]])
          draw(b<0 ? 1 : 6,cx+a*rx,cy, cx+a*rx,cy+b*ry*k, cx+a*rx*k,cy+b*ry, cx,cy+b*ry, 1);
        draw(5,cx-rx*.8,cy-ry*.38, cx-rx*.7,cy-ry*.62, cx-rx*.55,cy-ry*.72, cx-rx*.4,cy-ry*.79, 1);
        draw(11,x,87,39,4,0);
        draw(14,x,87,57,8,0);
      }
      break;
    }
    case 'tree': {
      glow(303,23,10);
      draw(13, 0,96, 95,108, 132,77, 199,89, 278,101, 305,83, 360,98, 360,110, 0,110, 0,108);
      draw(7, 0,96, 95,108, 132,77, 199,89, 1);
      draw(2, 166,88, 194,71, 151,64, 183,28, 161,64, 200,74, 183,88);
      const groups = data.branches.slice(0,8);
      groups.forEach((count,i)=>{
        const side = i%2 ? 1 : -1;
        const t = (i+1)/(groups.length+1);
        const distance = Math.min(120,40+groups.length*11)*(1-.8*t);
        const x = 175+side*distance, y = 66-52*t+2*Math.sin(i*3);
        const start = 80-44*t;
        const trunk = t < .3 ? 177 : t < .75 ? 173 : 176;
        draw(2,trunk,start, 175+side*12,y, x-side*14,y+18, x,y, 1);
        for (let j=0;j<Math.min(8,count);j++) {
          const a = (j+1)*tau/9;
          // Crowns continue growing after the first eight leaves.
          const spread = Math.min(1,Math.log2(1+count)/7);
          const dx = Math.cos(a)*(18+11*spread), dy = Math.sin(a)*(9+5*spread);
          draw(7,x,y,x+dx*.65,y+dy*.65);
          leaf(j%3 ? 6 : 9,x+dx*.65,y+dy*.65,dx*.55,dy*.65);
        }
        if (count>8) {
          const buds = Math.min(Math.floor(193/groups.length)-20,Math.ceil(Math.sqrt(count-8)*1.6));
          for (let k=0;k<buds;k++) {
            const a = k*2.4+i, r = 6+1.6*k;
            draw(k%3===0 ? 5 : 6,x+r*Math.cos(a),y+.54*r*Math.sin(a),1);
          }
        }
        glow(x,y,2+rise(count));
      });
      break;
    }
  }
  return commands;
}
