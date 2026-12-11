import {useEffect,useState} from 'react';
import {gallery} from './data.js';
// The six visible photos the most people reacted to. The database ranks them
// (see the trip_engine_most_liked migration); this only draws the strip and
// opens a tile in the normal photo viewer. It stays hidden until a photo has
// at least one reaction, and a trip can turn it off with features.mostLiked=false.
export default function MostLiked({slug,trip,refreshKey,onOpen}){
 const [list,setList]=useState([]);
 const off=trip?.features?.mostLiked===false;
 useEffect(()=>{if(off)return;let active=true;gallery(slug,{action:'top'}).then(v=>{if(active)setList((v?.photos||[]).filter(p=>p.likes>0).slice(0,6));}).catch(()=>{if(active)setList([]);});return()=>{active=false;};},[slug,refreshKey,off]);
 if(off||!list.length)return null;
 const people=n=>`${n} ${n===1?'person':'people'}`;
 return <section className="engine-most-liked" aria-labelledby="engine-most-liked-title">
  <h3 id="engine-most-liked-title">Most liked</h3>
  <ol>{list.map((p,i)=><li key={p.id} className={i?'':'first'}><button type="button" onClick={()=>onOpen(p)} aria-label={`Open photo shared by ${p.contributor}, loved by ${people(p.likes)}`}><img src={i?p.thumb:(p.web||p.thumb)} alt="" loading="lazy"/><span className="engine-most-liked-count">♥ {p.likes}</span></button></li>)}</ol>
 </section>;
}
