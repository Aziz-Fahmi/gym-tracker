(function(){
const TODAY = new Date(2026, 8, 30), DAY = 864e5;
const MON = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
const MONL = ['January','February','March','April','May','June','July','August','September','October','November','December'];
const DOW = ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'];
const MUSCLES = ['Chest','Shoulders','Back','Legs','Arms','Core'];
const EQUIP = ['Barbell','Dumbbell','Cable','Machine','Bodyweight','Kettlebell'];
const CATS = ['Compound','Accessory'];
const ACT_ICON = {Running:'ph-person-simple-run', Cycling:'ph-bicycle', Swimming:'ph-swimming-pool', Walking:'ph-person-simple-walk', 'Martial Arts':'ph-hand-fist'};
const pad = n => String(n).padStart(2,'0');
const clock = s => { s = Math.max(0, Math.floor(s)); const h = Math.floor(s/3600), m = Math.floor(s%3600/60), x = s%60; return h ? `${h}:${pad(m)}:${pad(x)}` : `${pad(m)}:${pad(x)}`; };
const hm = m => { m = Math.round(m); return m >= 60 ? `${Math.floor(m/60)}h ${m%60}m` : `${m}m`; };
const r25 = x => Math.round(x/2.5)*2.5;
const fmtN = n => { const v = Math.round(n*10)/10; return v%1 === 0 ? String(v) : v.toFixed(1); };
const ord = n => { const s = ['th','st','nd','rd'], v = n%100; return n + (s[(v-20)%10] || s[v] || s[0]); };
const sameDay = (a,b) => a.getFullYear()===b.getFullYear() && a.getMonth()===b.getMonth() && a.getDate()===b.getDate();
const dayKey = d => d.getFullYear()*10000 + d.getMonth()*100 + d.getDate();
const fromKey = k => new Date(Math.floor(k/10000), Math.floor(k%10000/100), k%100);
const wkStart = d => new Date(d.getFullYear(), d.getMonth(), d.getDate() - ((d.getDay()+6)%7));
const dateLbl = d => `${DOW[d.getDay()]}, ${MON[d.getMonth()]} ${d.getDate()}`;
const fullDate = d => `${DOW[d.getDay()]}, ${MONL[d.getMonth()]} ${d.getDate()}, ${d.getFullYear()}`;
const timeLbl = d => { let h = d.getHours(); const m = d.getMinutes(), ap = h >= 12 ? 'PM' : 'AM'; h = h%12 || 12; return `${h}:${pad(m)} ${ap}`; };
let uid = 1; const nid = () => 'i' + (uid++);
const clamp = (v,a,b) => Math.max(a, Math.min(b, v));

const SCALE = {kg:{min:30,max:200,step:.1,major:50,mid:10,unit:'kg'}, lbs:{min:60,max:440,step:.2,major:50,mid:25,unit:'lbs'}, cm:{min:120,max:220,step:1,major:5,mid:0,unit:'cm'}, ft:{min:48,max:90,step:1,major:12,mid:6,unit:''}};
Object.values(SCALE).forEach(x => x.n = Math.round((x.max-x.min)/x.step) + 1);
const valAt = (u,i) => SCALE[u].min + i*SCALE[u].step;
const fmtScale = (u,v) => u === 'ft' ? `${Math.floor(v/12)}'${Math.round(v%12)}"` : fmtN(v);
const toBaseU = (u,v) => u === 'lbs' ? v/2.20462 : u === 'ft' ? v*2.54 : v;
const fromBaseU = (u,b) => u === 'lbs' ? b*2.20462 : u === 'ft' ? b/2.54 : b;
const idxFor = (u,b) => clamp(Math.round((fromBaseU(u,b) - SCALE[u].min)/SCALE[u].step), 0, SCALE[u].n-1);
const TICKS = {};
function ticksFor(u){ if (TICKS[u]) return TICKS[u]; const sc = SCALE[u], out = [];
  for (let i = 0; i < sc.n; i++){ const major = i%sc.major === 0, mid = !major && sc.mid && i%sc.mid === 0;
    out.push({h: major ? 46 : mid ? 32 : 20, w: major ? 2 : mid ? 1.5 : 1, c: major ? 'var(--color-neutral-200)' : mid ? 'var(--color-neutral-500)' : 'var(--color-neutral-700)', label: major ? fmtScale(u, valAt(u,i)) : ''}); }
  return TICKS[u] = out; }

const LIB0 = [
 ['bench','Bench Press','Compound','Barbell','Chest',0,80],['incline','Incline Dumbbell Press','Accessory','Dumbbell','Chest',0,30],['fly','Cable Fly','Accessory','Cable','Chest',0,20],
 ['ohp','Overhead Press','Compound','Barbell','Shoulders',0,52.5],['lateral','Lateral Raise','Accessory','Dumbbell','Shoulders',0,12],
 ['squat','Squat','Compound','Barbell','Legs',0,120],['rdl','Romanian Deadlift','Compound','Barbell','Legs',0,110],['legpress','Leg Press','Accessory','Machine','Legs',0,220],['kbswing','Kettlebell Swing','Accessory','Kettlebell','Legs',0,24],
 ['deadlift','Deadlift','Compound','Barbell','Back',0,160],['row','Barbell Row','Compound','Barbell','Back',0,80],['pulldown','Lat Pulldown','Accessory','Cable','Back',0,70],['pullup','Pull-up','Compound','Bodyweight','Back',0,0],
 ['curl','Bicep Curl','Accessory','Dumbbell','Arms',0,16],['pushdown','Triceps Pushdown','Accessory','Cable','Arms',0,35],
 ['plank','Plank','Accessory','Bodyweight','Core',1,0],['hlr','Hanging Leg Raise','Accessory','Bodyweight','Core',0,0]];

function seed(){
  let r = 7; const rnd = () => { r = (r*9301 + 49297) % 233280; return r/233280; };
  const lib = LIB0.map(([id,name,category,equipment,muscle,timed,base]) => ({id,name,category,equipment,muscle,timed:!!timed,base,isNew:id==='kbswing',photo:false}));
  const L = {}; lib.forEach(e => L[e.id] = e);
  const acts = ['Running','Cycling','Swimming','Walking'].map(n => ({id:nid(), name:n, photos:n==='Running'?2:0, isNew:false}));
  acts.push({id:nid(), name:'Martial Arts', photos:0, isNew:true});
  const set = (kg,reps,n,extra) => Array.from({length:n}, () => Object.assign({kg,reps}, extra||{}));
  const ppl = {id:'rppl', name:'Push Pull Legs', desc:'3-day hypertrophy split', custom:true, days:[
    {id:nid(),name:'Push',items:[{exId:'bench',sets:set(77.5,8,3)},{exId:'incline',sets:set(28,10,3)},{exId:'lateral',sets:set(10,15,3)},{exId:'pushdown',sets:set(32.5,12,3)}]},
    {id:nid(),name:'Pull',items:[{exId:'row',sets:set(72.5,8,3)},{exId:'pulldown',sets:set(62.5,10,3)},{exId:'curl',sets:set(14,10,3)},{exId:'plank',sets:set(0,0,3,{secs:60})}]},
    {id:nid(),name:'Legs',items:[{exId:'squat',sets:set(110,5,3)},{exId:'rdl',sets:set(95,8,3)},{exId:'legpress',sets:set(200,10,3)},{exId:'hlr',sets:set(0,12,3)}]}]};
  const lifts = [['ohp',52.5],['deadlift',160],['bench',80],['squat',120]];
  const waves = [['5/5/5+',[.65,.75,.85],[5,5,5]],['3/3/3+',[.7,.8,.9],[3,3,3]],['5/3/1+',[.75,.85,.95],[5,3,1]]];
  const days531 = []; waves.forEach(([lab,pc,reps],wi) => lifts.forEach(([k,tm]) => days531.push({id:nid(), name:L[k].name, week:wi+1, label:lab,
    items:[{exId:k, sets:pc.map((p,i) => ({kg:r25(tm*.9*p), reps:reps[i], amrap:i===2}))}, {exId:k, sets:set(r25(tm*.45),10,5)}]})));
  const w531 = {id:'r531', name:'5/3/1 Boring But Big', desc:'3-week wave + 5×10', custom:false, days:days531};
  const hist = []; let k = 0; const start = new Date(2026,5,1);
  for (let d = new Date(start); d < TODAY; d.setDate(d.getDate()+1)){
    const dow = d.getDay();
    if ([1,3,5].includes(dow) && rnd() > .12){
      const day = ppl.days[k++ % 3], f = .9 + .1*((d-start)/(TODAY-start));
      const NOTES = ['Elbow a bit sore — keep grip neutral', 'Felt strong, add weight next time', 'Pause at the bottom, control the negative', 'Last set was a grind, stay here', 'Brace harder, lower back rounded on rep 6', 'Use the wider grip, felt better on shoulders'];
      const exercises = day.items.map((it,ii) => ({exId:it.exId, note: rnd() < .35 ? NOTES[Math.floor(rnd()*NOTES.length)] : '', sets:[...(ii===0 ? [{kg:r25(it.sets[0].kg*.5), reps:10, secs:0, type:'W'}] : []),
        ...it.sets.map(x => ({kg:r25(x.kg*f), reps:x.reps, secs:x.secs ? Math.round(x.secs*(.8+rnd()*.5)) : 0, type:'N'}))].map(x => Object.assign(x,{done:true}))}));
      const activities = rnd() < .25 ? [{typeId:acts[1].id, dur:20+Math.round(rnd()*15), dist:+(6+rnd()*5).toFixed(1), note:''}] : [];
      hist.push({id:nid(), kind:'workout', status:'completed', name:day.name, from:'Push Pull Legs', date:new Date(d.getFullYear(),d.getMonth(),d.getDate(),18,Math.round(rnd()*50)), dur:50+Math.round(rnd()*25), media:rnd()<.2, exercises, activities});
    }
    if (dow === 6 && rnd() > .35) hist.push({id:nid(), kind:'activity', status:'completed', typeId:acts[0].id, date:new Date(d.getFullYear(),d.getMonth(),d.getDate(),9,15), dur:28+Math.round(rnd()*20), dist:+(5+rnd()*4).toFixed(1), photos:rnd()<.4?2:0, note:''});
  }
  hist.reverse();
  const bw = []; let kg = 82.4;
  for (let d = new Date(start); d <= TODAY; d = new Date(d.getTime()+7*DAY)){ kg -= .28 - rnd()*.3; bw.push({id:nid(), date:new Date(d), kg:Math.round(kg*10)/10, photo:bw.length%6===0}); }
  const profile = {name:'Alex', email:'alex@home.lan', age:'31', sex:'Male', birthday:'1995-03-14', bio:'Chasing a 200 kg deadlift.', avatar:false, heightCm:178, weightKg:bw[bw.length-1].kg};
  return {lib, acts, routines:[w531, ppl], hist, bw, profile};
}
function upsertBw(bw, kg){ kg = Math.round(kg*10)/10; const i = bw.findIndex(b => sameDay(b.date, TODAY));
  if (i >= 0) return bw.map((b,j) => j===i ? Object.assign({}, b, {kg}) : b);
  return [...bw, {id:nid(), date:new Date(TODAY), kg, photo:false}]; }
const volOf = w => w.exercises.reduce((a,e) => a + e.sets.reduce((b,x) => b + (x.done !== false && x.type !== 'W' ? x.kg*x.reps : 0), 0), 0);
const setsOf = w => w.exercises.reduce((a,e) => a + e.sets.filter(x => x.done !== false).length, 0);
const DATASETS = {Workouts:[['date',1],['workout',1],['exercise',1],['set',1],['weight',1],['reps',1],['duration',0],['notes',0]], Bodyweight:[['date',1],['weight',1],['photo',0]], Activities:[['date',1],['activity',1],['duration',1],['distance',0],['notes',0]], Routines:[['routine',1],['day',1],['exercise',1],['set',1],['reps',1],['weight',0]]};

window.GymData = {TODAY, DAY, MON, MONL, DOW, MUSCLES, EQUIP, CATS, ACT_ICON, pad, clock, hm, r25, fmtN, ord, sameDay, dayKey, fromKey, wkStart, dateLbl, fullDate, timeLbl, nid, clamp, SCALE, valAt, fmtScale, toBaseU, fromBaseU, idxFor, ticksFor, seed, upsertBw, volOf, setsOf, DATASETS};
})();
