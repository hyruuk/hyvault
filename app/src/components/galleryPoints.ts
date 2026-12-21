import { scenePoints } from '../../shared/points';
import type { Item } from '../../shared/types';
import { defaultWidgetSettings, views, type View } from '../../shared/widget';
import type { Knowledge } from '../lib/knowledge';

export function galleryPoints(view:View,items:Item[],today:string,knowledge:Knowledge, hidden:string[] = []) {
  return scenePoints(view, items, today, knowledge.graph?.edges ?? [], knowledge.refused,
    knowledge.themes ?? [], {...defaultWidgetSettings,hidden});
}

export function linkedPoint(hash:string) {
  const [route,query] = hash.split('?');
  const view = (Object.keys(views) as View[]).filter(id=>id!=='tasks').find(id=>route==='#/today/'+id);
  const raw = new URLSearchParams(query).getAll('point');
  const point = view && raw.length===1 && /^(0|[1-9]\d?)$/.test(raw[0]) ? Number(raw[0]) : -1;
  return {view,point};
}
