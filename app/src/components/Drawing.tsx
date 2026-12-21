import { palettes, type Scene } from '../../shared/scene';
import type { WidgetSettings } from '../../shared/widget';

export function Drawing({drawing,theme}: {drawing: Scene; theme: WidgetSettings['theme']}) {
  return <svg viewBox="0 0 360 108" width="100%" role="img" aria-label={drawing.label} stroke-linecap="round" stroke-linejoin="round">
    {drawing.shapes.map(([index,x,y,...p],i)=>{
      const color = palettes[theme][index%5];
      const opacity = index >= 10 ? .22 : index >= 5 ? .48 : 1;
      const stroke = { stroke:color, 'stroke-width':.85, fill:'none', opacity };
      if (p.length === 1) return <circle key={i} cx={x} cy={y} r={p[0]} fill={color} opacity={opacity}/>;
      if (p.length === 2) return <line key={i} x1={x} y1={y} x2={p[0]} y2={p[1]} {...stroke}/>;
      if (p.length === 3) return <ellipse key={i} cx={x} cy={y} rx={p[0]} ry={p[1]} transform={`rotate(${p[2]} ${x} ${y})`} {...stroke}/>;
      if (p.length === 7) return <path key={i} d={`M${x} ${y} C${p.slice(0,6).join(' ')}`} {...stroke}/>;
      return <path key={i} d={`M${x} ${y} C${p.join(' ')} Z`} fill={color} opacity={opacity}/>;
    })}
  </svg>;
}
