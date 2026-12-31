import { useEffect, useRef } from 'preact/hooks';
import type { View } from '../../shared/widget';
import './motion.css';
import { palettes, type Scene } from '../../shared/scene';


// Animate connected parts together. A branch pivots at the trunk and a plant
// at the soil. All project marks, including rings, follow the same ellipse.
function layers(view: View, shapes: number[][]) {
  const groups: {kind:string; start:number; end:number}[] = [];
  let i=0;
  while (i<shapes.length) {
    const start=i, s=shapes[i++];
    let kind='';
    if (view==='tree' && s.length===10 && s[0]===2) {
      kind='limb';
      while (i<shapes.length && shapes[i].length!==10) i++;
    } else if (view==='garden' && s.length===10 && s[2]===89 && s[1]>0) {
      kind='plant';
      while (i<shapes.length && shapes[i].length!==6) i++;
    } else if (view==='orbits' && s.length===6 && s[5]===0) {
      kind='planet';
      while (i<shapes.length && !(shapes[i].length===6 && shapes[i][5]===0)) i++;
    } else if (view==='idea' && s.length===15) {
      kind='boat';
      while (shapes[i]?.length===15) i++;
      if (shapes[i]?.length===10) i++; // the rod
    } else if (view==='idea' && s.length===27) {
      kind='bubble';
      while (shapes[i]?.length===10) i++;
    } else if (view==='idea' && s.length===6) kind='wake';
    else if (view==='idea' && s.length===5) kind='reflection';
    else if (view==='tide' && s.length===10) {
      kind='swell';
      while (shapes[i]?.length===10 && shapes[i][1]!==11) i++;
    } else if (view==='heatmap' && s.length===6) kind='today-ring';
    else if (view==='graph' && s.length===5 && start%5===0) kind='thread';
    else if (view==='week' && s.length===4) kind='dew';
    else if (view==='universe' && s.length===6) {
      kind='galaxy';
      while (i<shapes.length && shapes[i].length!==6) i++;
    } else if (s.length===4 && s[3]===1 && start%3===0 && ['idea','universe','orbits'].includes(view)) kind='star';
    else if (s.length===4 && s[3]>=9 && s[0]===11) kind='aura';
    groups.push({kind,start,end:i});
  }
  return groups;
}

// Each contour is one continuous path. Move its control points in SVG space,
// keeping the measured workload and every hit target stationary.
function TideLine({segments,ink}:{segments:number[][];ink:string}) {
  const ref=useRef<SVGPathElement>(null);
  const color=segments[0][0];
  const row=segments[0][2]/6;
  const path=(time?:number)=>{
    const y=(x:number,v:number)=>time==null ? v : v+1.95*Math.sin(x*.022-time*.00065-row*.3);
    return 'M11 '+y(11,segments[0][2])+segments.map(([,x,a,b,,c,,end,z])=>
      ' C'+b+' '+y(x,a)+' '+c+' '+y(end,z)+' '+end+' '+y(end,z)).join('');
  };
  useEffect(()=>{
    const node=ref.current;
    if (!node || color===1) return;
    const reduced=matchMedia('(prefers-reduced-motion: reduce)');
    let frame=0, visible=false;
    const tick=(t:number)=>{node.setAttribute('d',path(t)); frame=requestAnimationFrame(tick);};
    const sync=()=>{
      cancelAnimationFrame(frame);
      if (reduced.matches) node.setAttribute('d',path());
      else if (visible) frame=requestAnimationFrame(tick);
    };
    const observer=new IntersectionObserver(([entry])=>{visible=entry.isIntersecting; sync();});
    observer.observe(node);
    reduced.addEventListener('change',sync);
    return ()=>{observer.disconnect();cancelAnimationFrame(frame);reduced.removeEventListener('change',sync);};
  },[JSON.stringify(segments)]);
  return <path ref={ref} d={path()} stroke={ink} stroke-width="1" opacity={color>=10 ? .29 : color>=5 ? .52 : 1} fill="none"/>;
}

export function Drawing({drawing,theme,view,selected=-1,bubble=[]}: {
  drawing:Scene; theme:keyof typeof palettes; view:View; selected?:number;
  /** the lines written in the bubble of the boat */
  bubble?:string[]
}) {
  const root=useRef<SVGSVGElement>(null);
  const shapes=drawing.shapes;
  // Browser interpolation keeps orbital motion independent of UI renders.
  const orbitKey=view==='orbits' ? JSON.stringify(shapes) : '';
  useEffect(()=>{
    if (!orbitKey || !root.current) return;
    const planets=root.current.querySelectorAll<SVGGElement>('.planet');
    const media=matchMedia('(prefers-reduced-motion: reduce)');
    let animations:Animation[]=[];
    const stop=()=>{ animations.forEach(a=>a.cancel()); animations=[]; };
    const play=()=>{
      stop();
      if (media.matches) return;
      planets.forEach((g,i)=>{
        const [rx,ry,x,y]=g.dataset.orbit!.split(',').map(Number);
        const angle=Math.atan2((y-54)/ry,(x-180)/rx);
        const path=Array.from({length:181},(_,j)=>{
          const a=angle+j*Math.PI/90;
          return {transform:'translate('+(180+rx*Math.cos(a)-x)+'px,'+(54+ry*Math.sin(a)-y)+'px)'};
        });
        animations.push(g.animate(path,{duration:1000*(75+rx*.86+i*4),iterations:Infinity}));
      });
    };
    play();
    media.addEventListener('change',play);
    return ()=>{stop(); media.removeEventListener('change',play);};
  },[orbitKey]);
  const marks=shapes.map(([index,x,y,...p],i)=>{
      const color = palettes[theme][index%5];
      const opacity = index >= 10 ? .22 : index >= 5 ? .48 : 1;
      const stroke = { stroke:color, 'stroke-width':.85, fill:'none', opacity };
      if (p.length === 1) return <circle key={i} cx={x} cy={y} r={p[0]} fill={color} opacity={opacity}/>;
      if (p.length === 2) return <line key={i} x1={x} y1={y} x2={p[0]} y2={p[1]} {...stroke}/>;
      if (p.length === 3) return <ellipse key={i} cx={x} cy={y} rx={p[0]} ry={p[1]} transform={`rotate(${p[2]} ${x} ${y})`} {...stroke}/>;
      if (p.length === 7) return <path key={i} d={`M${x} ${y} C${p.slice(0,6).join(' ')}`} {...stroke}/>;
      return <path key={i} d={`M${x} ${y} C${p.join(' ')} Z`} fill={color} opacity={opacity}/>;
  });
  let planet=-1;
  return <svg ref={root} viewBox="0 0 360 108" width="100%" role="img" aria-label={drawing.label}
    class="living-art" stroke-linecap="round" stroke-linejoin="round">
    {layers(view,shapes).map(({kind,start,end})=>{
      const [,x,y,rx,ry]=shapes[start];
      if (!kind) return marks[start];
      if (kind==='swell') return <TideLine key={start} segments={shapes.slice(start,end)} ink={palettes[theme][shapes[start][0]%5]}/>;
      if (kind==='planet') {
        planet++;
        const [,cx,cy]=shapes[start+1];
        return <g key={start}>
          {marks[start]}
          <g class="planet" data-orbit={[rx,ry,cx,cy].join(',')}>
            {marks.slice(start+1,end)}
            {selected===planet && <circle cx={cx} cy={cy} r="12" class="lamp" stroke-width=".85"/>}
          </g>
        </g>;
      }
      if (kind==='plant') {
        const [, , , , , , , cx,cy]=shapes[start];
        const bloom=shapes[end-1].length===4 ? end-7 : end;
        return <g class="plant" key={start} style={{transformOrigin:x+'px 89px',animationDelay:-x*.014+'s'}}>
          {marks.slice(start,bloom)}
          {bloom<end && <g class="petals" style={{transformOrigin:cx+'px '+cy+'px',animationDelay:-x*.019+'s'}}>
            {marks.slice(bloom,end)}
          </g>}
        </g>;
      }
      if (kind==='bubble') {
        const s=shapes[start], cx=(s[1]+s[13])/2;
        return <g key={start} class={kind}>
          {marks.slice(start,end)}
          <text x={cx} text-anchor="middle" font-size="10.5" fill={palettes[theme][theme==='dark' ? 0 : 4]}>
            {bubble.map((line,i)=><tspan key={i} x={cx} y={s[2]+3.7+(i-(bubble.length-1)/2)*12.5}>{line}</tspan>)}
          </text>
        </g>;
      }
      const pivot=kind==='boat' ? [x+27,86.75] : kind==='wake' ? [x,86.75] : [x,y];
      const phase=kind==='wake' ? (start===shapes.length-1 ? -5 : 0) : -(x*.021+start*.51)%8;
      return <g key={start} class={kind} style={{transformOrigin:pivot[0]+'px '+pivot[1]+'px',animationDelay:phase+'s'}}>
        {kind==='wake' ? <ellipse cx={x} cy={86.75} rx="65" ry="9" vector-effect="non-scaling-stroke" stroke={palettes[theme][1]} stroke-width=".8" fill="none"/> :
          kind==='thread' ? <>{marks[start]}<line x1={x} y1={y} x2={rx} y2={ry} stroke={palettes[theme][0]} pathLength="100"/></> :
          marks.slice(start,end)}
      </g>;
    })}
  </svg>;
}
