import { useState, useEffect, useRef } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import LoginPage from "./LoginPage";
import { api, clearUser, tryRefresh } from "./api";

const FISCAL_MONTHS = [
  { key:"sept",   label:"September", year:2025, targetHrs:80  },
  { key:"oct",    label:"October",   year:2025, targetHrs:80  },
  { key:"nov",    label:"November",  year:2025, targetHrs:80  },
  { key:"dec",    label:"December",  year:2025, targetHrs:80  },
  { key:"jan",    label:"January",   year:2026, targetHrs:80  },
  { key:"feb",    label:"February",  year:2026, targetHrs:80  },
  { key:"march",  label:"March",     year:2026, targetHrs:80  },
  { key:"april",  label:"April",     year:2026, targetHrs:80  },
  { key:"may",    label:"May",       year:2026, targetHrs:80  },
  { key:"june",   label:"June",      year:2026, targetHrs:80  },
  { key:"july",   label:"July",      year:2026, targetHrs:80  },
  { key:"august", label:"August",    year:2026, targetHrs:80  },
];


function timeToMins(t) {
  if (!t) return null;
  const [h,m] = t.split(":").map(Number);
  return h*60+m;
}
// Use server-provided hoursWorked when available, fall back to local calc
function calcHours(entry) {
  if (typeof entry.hoursWorked === "number") return entry.hoursWorked;
  const inM=timeToMins(entry.timeIn), outM=timeToMins(entry.timeOut);
  if(inM===null||outM===null) return 0;
  let total=outM-inM;
  if(entry.lunchOut&&entry.lunchIn){const lo=timeToMins(entry.lunchOut),li=timeToMins(entry.lunchIn);if(lo!==null&&li!==null)total-=(li-lo);}
  if(entry.breaks)entry.breaks.forEach(b=>{if(b.start&&b.end){const bs=timeToMins(b.start),be=timeToMins(b.end);if(bs!==null&&be!==null)total-=(be-bs);}});
  return Math.max(0,total/60);
}
function totalBreakMins(entry) {
  let t=0;
  if(entry.lunchOut&&entry.lunchIn){const lo=timeToMins(entry.lunchOut),li=timeToMins(entry.lunchIn);if(lo!==null&&li!==null)t+=(li-lo);}
  if(entry.breaks)entry.breaks.forEach(b=>{if(b.start&&b.end){const bs=timeToMins(b.start),be=timeToMins(b.end);if(bs!==null&&be!==null)t+=(be-bs);}});
  return t;
}
function getMonthKey(dateStr) {
  const d=new Date(dateStr+"T00:00:00"),m=d.getMonth(),y=d.getFullYear();
  const map={"8-2025":"sept","9-2025":"oct","10-2025":"nov","11-2025":"dec","0-2026":"jan","1-2026":"feb","2-2026":"march","3-2026":"april","4-2026":"may","5-2026":"june","6-2026":"july","7-2026":"august"};
  return map[`${m}-${y}`]||null;
}
function nowHHMM(){const n=new Date();return`${String(n.getHours()).padStart(2,"0")}:${String(n.getMinutes()).padStart(2,"0")}`;}
function todayStr(){return new Date().toISOString().split("T")[0];}
function fmt(h){if(!h||h===0)return"0h 0m";const hrs=Math.floor(h),mins=Math.round((h-hrs)*60);return mins?`${hrs}h ${mins}m`:`${hrs}h`;}
function fmtMins(m){if(!m)return"0m";const h=Math.floor(m/60),mn=m%60;return h?`${h}h ${mn}m`:`${mn}m`;}
function elapsed(fromISO){
  const diff=Math.floor((Date.now()-new Date(fromISO).getTime())/1000);
  const h=Math.floor(diff/3600),m=Math.floor((diff%3600)/60),s=diff%60;
  return`${String(h).padStart(2,"0")}:${String(m).padStart(2,"0")}:${String(s).padStart(2,"0")}`;
}

const S=`
@import url('https://fonts.googleapis.com/css2?family=DM+Mono:ital,wght@0,300;0,400;0,500;1,300&family=Syne:wght@400;600;700;800&display=swap');
*{box-sizing:border-box;margin:0;padding:0}
:root{--bg:#080808;--s1:#111;--s2:#181818;--s3:#202020;--b1:#1e1e1e;--b2:#2a2a2a;--b3:#383838;--t1:#f2ede4;--t2:#999;--t3:#555;--acc:#c8f135;--acc2:#35f1a8;--acc3:#f1a835;--red:#f14435;--red2:#2a1212;--font-h:'Syne',sans-serif;--font-m:'DM Mono',monospace;--r:6px;--r2:10px;--r3:14px}
body{background:var(--bg);color:var(--t1);font-family:var(--font-m);min-height:100vh}
.lw{min-height:100vh;display:flex;align-items:center;justify-content:center;padding:24px;position:relative;overflow:hidden}
.lbg{position:absolute;inset:0;pointer-events:none}
.lbg-g{position:absolute;inset:0;background-image:linear-gradient(var(--b1) 1px,transparent 1px),linear-gradient(90deg,var(--b1) 1px,transparent 1px);background-size:48px 48px;opacity:.35}
.lbg-glow{position:absolute;width:700px;height:700px;border-radius:50%;background:radial-gradient(circle,rgba(200,241,53,.06) 0%,transparent 65%);top:50%;left:50%;transform:translate(-50%,-50%)}
.lcard{position:relative;z-index:1;width:100%;max-width:400px;background:var(--s1);border:1px solid var(--b2);border-radius:var(--r3);padding:40px 36px}
.llogo{display:flex;align-items:center;gap:12px;margin-bottom:36px}
.llogo-mark{width:34px;height:34px;background:var(--acc);border-radius:8px;display:flex;align-items:center;justify-content:center}
.llogo-mark svg{width:16px;height:16px}
.llogo-title{font-family:var(--font-h);font-size:17px;font-weight:700;letter-spacing:-.3px}
.llogo-sub{font-size:10px;text-transform:uppercase;letter-spacing:.08em;color:var(--t2);margin-top:2px}
.lform-h{font-family:var(--font-h);font-size:24px;font-weight:800;margin-bottom:5px}
.lform-d{font-size:11px;color:var(--t2);margin-bottom:28px;line-height:1.6}
.ff{margin-bottom:16px}
.ff label{display:block;font-size:10px;text-transform:uppercase;letter-spacing:.07em;color:var(--t2);margin-bottom:7px}
.ff input{width:100%;background:var(--s2);border:1px solid var(--b2);border-radius:var(--r);padding:11px 14px;color:var(--t1);font-family:var(--font-m);font-size:13px;outline:none;transition:border .15s,background .15s}
.ff input:focus{border-color:var(--acc);background:var(--s3)}
.lerr{background:var(--red2);border:1px solid #3a1818;border-radius:var(--r);padding:10px 14px;font-size:12px;color:var(--red);margin-bottom:16px}
.lbtn{width:100%;padding:13px;background:var(--acc);color:#111;font-family:var(--font-m);font-size:12px;font-weight:500;text-transform:uppercase;letter-spacing:.08em;border:none;border-radius:var(--r);cursor:pointer;transition:opacity .15s;margin-top:4px}
.lbtn:hover{opacity:.85}
.lhint{margin-top:20px;padding-top:18px;border-top:1px solid var(--b1);font-size:10px;color:var(--t3);line-height:1.9}
.lhint-ttl{color:var(--t2);margin-bottom:4px}
.lhint code{background:var(--s3);padding:2px 6px;border-radius:3px;font-family:var(--font-m);color:var(--t2)}
.llink-row{margin-top:20px;text-align:center;font-size:11px;color:var(--t3)}
.llink-row button{background:none;border:none;color:var(--acc);font-size:11px;cursor:pointer;font-family:var(--font-m);text-decoration:underline;padding:0}
.lbtn:disabled{opacity:.5;cursor:not-allowed}
.dev-code{background:#1a2406;border:1px solid #3a4a10;border-radius:6px;padding:10px 14px;font-size:12px;color:var(--acc);margin-bottom:16px}
.dc-note{font-size:10px;color:var(--t3);margin-top:4px}
.aw{min-height:100vh;display:flex;flex-direction:column}
.topbar{display:flex;align-items:center;justify-content:space-between;padding:0 24px;height:56px;border-bottom:1px solid var(--b1);background:var(--s1);position:sticky;top:0;z-index:50}
.tl{display:flex;align-items:center;gap:14px}
.tlogo{display:flex;align-items:center;gap:10px}
.tmark{width:28px;height:28px;background:var(--acc);border-radius:6px;display:flex;align-items:center;justify-content:center}
.tmark svg{width:14px;height:14px}
.ttitle{font-family:var(--font-h);font-size:14px;font-weight:700;letter-spacing:-.2px}
.tr{display:flex;align-items:center;gap:12px}
.uchip{display:flex;align-items:center;gap:10px;background:var(--s2);border:1px solid var(--b2);border-radius:20px;padding:5px 12px 5px 6px}
.uav{width:26px;height:26px;border-radius:50%;background:var(--acc);display:flex;align-items:center;justify-content:center;font-size:10px;font-weight:500;color:#111}
.uname{font-size:11px;letter-spacing:.02em}
.urole{font-size:9px;color:var(--t2)}
.lclock{font-size:12px;color:var(--t2);letter-spacing:.04em;font-variant-numeric:tabular-nums}
.lout-btn{background:none;border:1px solid var(--b2);border-radius:var(--r);padding:6px 12px;color:var(--t2);font-family:var(--font-m);font-size:10px;text-transform:uppercase;letter-spacing:.07em;cursor:pointer;transition:all .15s}
.lout-btn:hover{border-color:var(--red);color:var(--red)}
.amain{flex:1;max-width:1120px;margin:0 auto;width:100%;padding:28px 20px 64px}
.srow{display:grid;grid-template-columns:repeat(4,1fr);gap:12px;margin-bottom:32px}
.sc{background:var(--s1);border:1px solid var(--b2);border-radius:var(--r2);padding:16px 18px}
.sc .sl{font-size:10px;text-transform:uppercase;letter-spacing:.07em;color:var(--t2);margin-bottom:8px}
.sc .sv{font-size:24px;font-family:var(--font-h);font-weight:600;line-height:1}
.sc .ss{font-size:10px;color:var(--t3);margin-top:5px}
.sc-acc .sv{color:var(--acc)}
.sc-pos .sv{color:var(--acc2)}
.sc-neg .sv{color:var(--red)}
.tabs{display:flex;gap:2px;margin-bottom:28px;border-bottom:1px solid var(--b1);flex-wrap:wrap}
.tab{padding:9px 16px;font-size:11px;text-transform:uppercase;letter-spacing:.06em;color:var(--t2);border:none;background:none;cursor:pointer;font-family:var(--font-m);border-bottom:2px solid transparent;transition:all .15s}
.tab:hover{color:var(--t1)}
.tab.active{color:var(--acc);border-bottom-color:var(--acc)}
.ci-widget{background:var(--s1);border:1px solid var(--b2);border-radius:var(--r3);overflow:hidden;margin-bottom:24px}
.ci-hdr{padding:18px 24px;border-bottom:1px solid var(--b1);display:flex;align-items:center;justify-content:space-between}
.ci-hdr-ttl{font-family:var(--font-h);font-size:15px;font-weight:600}
.sdot{width:8px;height:8px;border-radius:50%;background:var(--t3)}
.sdot.act{background:var(--acc2);box-shadow:0 0 0 3px rgba(53,241,168,.2);animation:dp 2s infinite}
.sdot.brk{background:var(--acc3);box-shadow:0 0 0 3px rgba(241,168,53,.2);animation:dp 2s infinite}
@keyframes dp{0%,100%{opacity:1}50%{opacity:.4}}
.ci-body{padding:24px}
.ci-idle{text-align:center;padding:16px 0}
.ci-idle-msg{font-size:12px;color:var(--t2);margin-bottom:20px;line-height:1.6}
.btn-ci{display:inline-flex;align-items:center;gap:10px;background:var(--acc);color:#111;border:none;border-radius:var(--r2);padding:14px 32px;font-family:var(--font-h);font-size:15px;font-weight:700;cursor:pointer;transition:opacity .15s;letter-spacing:.01em}
.btn-ci:hover{opacity:.85}
.ci-act{display:grid;grid-template-columns:1fr 1fr;gap:24px;align-items:start}
.ci-timer-blk{text-align:center;padding:16px 0}
.ci-timer{font-family:var(--font-h);font-size:44px;font-weight:800;letter-spacing:-1.5px;color:var(--acc);font-variant-numeric:tabular-nums;line-height:1}
.ci-timer.brk{color:var(--acc3)}
.ci-tlabel{font-size:10px;text-transform:uppercase;letter-spacing:.08em;color:var(--t2);margin-top:8px}
.ci-meta{font-size:11px;color:var(--t2);margin-top:10px;line-height:1.8}
.ci-meta strong{color:var(--t1)}
.ci-meta .hl{color:var(--acc)}
.ci-meta .ol{color:var(--acc3)}
.ci-actions{display:flex;flex-direction:column;gap:10px}
.ci-ig{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-bottom:4px}
.cic{background:var(--s2);border-radius:var(--r);padding:10px 12px}
.cicl{font-size:9px;text-transform:uppercase;letter-spacing:.07em;color:var(--t3);margin-bottom:4px}
.cicv{font-size:13px;font-weight:500}
.brk-log{background:var(--s2);border-radius:var(--r);padding:12px}
.brk-log-ttl{font-size:9px;text-transform:uppercase;letter-spacing:.07em;color:var(--t3);margin-bottom:8px}
.brk-row{display:flex;justify-content:space-between;font-size:11px;padding:3px 0;border-bottom:1px solid var(--b1);color:var(--t2)}
.brk-row:last-child{border:none}
.brk-row .brd{color:var(--acc3)}
.btn-brk{display:flex;align-items:center;justify-content:center;gap:8px;padding:11px;border-radius:var(--r);border:1px solid var(--b2);background:var(--s2);color:var(--acc3);font-family:var(--font-m);font-size:11px;text-transform:uppercase;letter-spacing:.07em;cursor:pointer;transition:all .15s}
.btn-brk:hover{border-color:var(--acc3);background:var(--s3)}
.btn-brk.res{color:var(--acc2)}
.btn-brk.res:hover{border-color:var(--acc2)}
.btn-co{display:flex;align-items:center;justify-content:center;gap:8px;padding:11px;border-radius:var(--r);border:1px solid var(--b2);background:var(--s2);color:var(--t2);font-family:var(--font-m);font-size:11px;text-transform:uppercase;letter-spacing:.07em;cursor:pointer;transition:all .15s}
.btn-co:hover{background:#200d0d;color:var(--red);border-color:#3a1010}
.fr{display:flex;gap:10px;align-items:center;margin-bottom:16px;flex-wrap:wrap}
.sl-lbl{font-size:10px;text-transform:uppercase;letter-spacing:.08em;color:var(--t2)}
.fr select,.ms-sel{background:var(--s2);border:1px solid var(--b2);color:var(--t1);padding:7px 12px;border-radius:var(--r);font-family:var(--font-m);font-size:11px;outline:none;cursor:pointer}
.fr select:focus,.ms-sel:focus{border-color:var(--acc)}
.etable{width:100%;border-collapse:collapse;font-size:12px}
.etable th{font-size:9px;text-transform:uppercase;letter-spacing:.07em;color:var(--t3);padding:0 12px 10px;text-align:left;font-weight:400}
.etable td{padding:10px 12px;border-top:1px solid var(--b1)}
.etable tr:hover td{background:#111}
.badge{display:inline-flex;align-items:center;font-size:10px;padding:3px 9px;border-radius:12px;letter-spacing:.04em;text-transform:uppercase}
.bg{background:#0d2416;color:#4ef8a8;border:1px solid #1a4028}
.by{background:#211e09;color:#f8d44e;border:1px solid #3a3210}
.br{background:#200d0d;color:#f84e4e;border:1px solid #3a1010}
.bo{background:#241808;color:#f8a84e;border:1px solid #3a2810}
.btn-sm{padding:5px 10px;font-size:10px;border-radius:var(--r);border:1px solid var(--b2);background:none;color:var(--t2);font-family:var(--font-m);cursor:pointer;text-transform:uppercase;letter-spacing:.05em;transition:all .15s}
.btn-sm:hover{border-color:var(--t1);color:var(--t1)}
.btn-sd{padding:5px 10px;font-size:10px;border-radius:var(--r);border:1px solid var(--red2);background:none;color:var(--red);font-family:var(--font-m);cursor:pointer;transition:all .15s}
.btn-sd:hover{background:var(--red2)}
.mpanel{background:var(--s1);border:1px solid var(--b2);border-radius:var(--r2);padding:24px;margin-bottom:24px}
.mgrid{display:grid;grid-template-columns:repeat(5,1fr) auto;gap:12px;align-items:end}
.ml{font-size:10px;text-transform:uppercase;letter-spacing:.06em;color:var(--t2);margin-bottom:6px;display:block}
.mi{width:100%;background:var(--s2);border:1px solid var(--b2);border-radius:var(--r);padding:9px 12px;color:var(--t1);font-family:var(--font-m);font-size:12px;outline:none;transition:border .15s}
.mi:focus{border-color:var(--acc)}
.btn-p{padding:9px 18px;border-radius:var(--r);border:none;font-family:var(--font-m);font-size:11px;background:var(--acc);color:#111;text-transform:uppercase;letter-spacing:.07em;cursor:pointer;transition:opacity .15s;white-space:nowrap}
.btn-p:hover{opacity:.85}
.btn-s{padding:9px 14px;border-radius:var(--r);border:1px solid var(--b2);font-family:var(--font-m);font-size:11px;background:none;color:var(--t2);text-transform:uppercase;letter-spacing:.07em;cursor:pointer;transition:all .15s;white-space:nowrap}
.btn-s:hover{border-color:var(--t1);color:var(--t1)}
.mprev{font-size:11px;color:var(--t2);margin-top:12px}
.mprev span{color:var(--acc);font-weight:500}
.wblocks{display:flex;flex-direction:column;gap:14px}
.wblock{border:1px solid var(--b2);border-radius:var(--r2);overflow:hidden}
.whdr{display:flex;justify-content:space-between;align-items:center;padding:11px 16px;background:#0e0e0e;border-bottom:1px solid var(--b1);flex-wrap:wrap;gap:8px}
.wt{font-size:11px;text-transform:uppercase;letter-spacing:.06em}
.wstats{display:flex;gap:16px;font-size:11px;flex-wrap:wrap}
.wstat{display:flex;gap:6px}
.wsl{color:var(--t3)}
.pbar{height:3px;background:var(--b2);border-radius:2px;overflow:hidden;margin:4px 16px 0}
.pfill{height:100%;border-radius:2px;background:var(--acc);transition:width .4s}
.pfill.ov{background:var(--acc2)}
.pfill.un{background:var(--acc3)}
.mgrid2{display:grid;grid-template-columns:repeat(3,1fr);gap:10px}
.mcard{background:var(--s1);border:1px solid var(--b2);border-radius:var(--r2);padding:14px 16px;cursor:pointer;transition:border .15s}
.mcard:hover,.mcard.cur{border-color:var(--acc)}
.mcn{font-size:10px;text-transform:uppercase;letter-spacing:.07em;color:var(--t2);margin-bottom:8px;display:flex;align-items:center;gap:8px}
.mch{font-size:20px;font-family:var(--font-h);font-weight:600}
.mcb{margin-top:10px}
.mcs{font-size:10px;color:var(--t3);margin-top:5px}
.pbadge{font-size:9px;background:#1a2406;border:1px solid #3a4a10;color:var(--acc);padding:2px 8px;border-radius:12px;text-transform:uppercase;letter-spacing:.06em;animation:dp 2s infinite}
.div{height:1px;background:var(--b1);margin:24px 0}
.s3{display:grid;grid-template-columns:repeat(3,1fr);gap:12px}
.emp{text-align:center;padding:40px;color:var(--t3);font-size:12px}
.toast{position:fixed;bottom:24px;right:24px;background:var(--s2);border:1px solid var(--acc);border-radius:var(--r2);padding:12px 20px;font-size:12px;color:var(--acc);z-index:200;animation:tin .2s ease}
@keyframes tin{from{opacity:0;transform:translateY(8px)}to{opacity:1;transform:translateY(0)}}
@media(max-width:720px){
  .srow{grid-template-columns:repeat(2,1fr)}
  .ci-act{grid-template-columns:1fr}
  .mgrid{grid-template-columns:1fr 1fr}
  .mgrid2{grid-template-columns:repeat(2,1fr)}
  .s3{grid-template-columns:1fr 1fr}
  .ttitle{display:none}
}
`;


function MainApp({user,onLogout}){
  const queryClient = useQueryClient();
  const [session,setSession]=useState(()=>{try{const s=localStorage.getItem(`ga_sess_${user.username}`);return s?JSON.parse(s):null;}catch{return null;}});
  const [tab,setTab]=useState("clock-in");
  const [filterMonth,setFilterMonth]=useState("all");
  const [dashMonth,setDashMonth]=useState(null);
  const [editId,setEditId]=useState(null);
  const [form,setForm]=useState({date:todayStr(),timeIn:"",lunchOut:"",lunchIn:"",timeOut:""});
  const [clock,setClock]=useState("");
  const [,setTick]=useState(0);
  const [toast,setToast]=useState(null);
  const toastT=useRef(null);

  // Clock ticker
  useEffect(()=>{
    const iv=setInterval(()=>{
      setTick(t=>t+1);
      const n=new Date();
      setClock(`${n.toLocaleDateString("en-US",{weekday:"short",month:"short",day:"numeric"})}  ${String(n.getHours()).padStart(2,"0")}:${String(n.getMinutes()).padStart(2,"0")}:${String(n.getSeconds()).padStart(2,"0")}`);
    },1000);
    return()=>clearInterval(iv);
  },[]);

  // Load entries via React Query
  const { data: entriesData, isLoading: loading, isError: entriesError } = useQuery({
    queryKey: ["entries"],
    queryFn:  () => api.getEntries({ limit: 500 }),
  });
  useEffect(() => {
    if (entriesError) showToast("Could not load entries — is the backend running?");
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [entriesError]);
  const entries = entriesData?.rows || [];

  // Keep active session in localStorage so a page refresh restores it
  useEffect(()=>{try{if(session)localStorage.setItem(`ga_sess_${user.username}`,JSON.stringify(session));else localStorage.removeItem(`ga_sess_${user.username}`);}catch{}},[session,user.username]);

  function showToast(msg){setToast(msg);clearTimeout(toastT.current);toastT.current=setTimeout(()=>setToast(null),3500);}

  // Mutations
  const addMutation = useMutation({
    mutationFn: (payload) => api.addEntry(payload),
    onSuccess:  () => { queryClient.invalidateQueries({ queryKey: ["entries"] }); },
  });

  const updateMutation = useMutation({
    mutationFn: ({ id, payload }) => api.updateEntry(id, payload),
    onSuccess:  () => { queryClient.invalidateQueries({ queryKey: ["entries"] }); },
  });

  const deleteMutation = useMutation({
    mutationFn: (id) => api.deleteEntry(id),
    onSuccess:  () => { queryClient.invalidateQueries({ queryKey: ["entries"] }); },
  });

  function handleClockIn(){
    const now=new Date();
    setSession({timeInISO:now.toISOString(),timeIn:nowHHMM(),date:todayStr(),breaks:[],onBreak:false,breakStartISO:null});
    showToast(`Clocked in at ${nowHHMM()}`);
  }

  function handleBreakToggle(){
    if(!session)return;
    if(!session.onBreak){
      setSession(s=>({...s,onBreak:true,breakStartISO:new Date().toISOString()}));
      showToast(`Break started at ${nowHHMM()}`);
    } else {
      const be=new Date(),bs=new Date(session.breakStartISO);
      const mins=Math.round((be-bs)/60000);
      const nb={start:session.breakStartISO.slice(11,16),end:nowHHMM(),mins};
      setSession(s=>({...s,onBreak:false,breakStartISO:null,breaks:[...s.breaks,nb]}));
      showToast(`Break ended · ${fmtMins(mins)} recorded`);
    }
  }

  function handleClockOut(){
    if(!session)return;
    let s=session;
    if(s.onBreak&&s.breakStartISO){
      const be=new Date(),bs=new Date(s.breakStartISO);
      const mins=Math.round((be-bs)/60000);
      s={...s,onBreak:false,breakStartISO:null,breaks:[...s.breaks,{start:s.breakStartISO.slice(11,16),end:nowHHMM(),mins}]};
    }
    const lunch=s.breaks[0]||null;
    const extraBreaks=s.breaks.slice(1);
    const payload={date:s.date,timeIn:s.timeIn,lunchOut:lunch?lunch.start:null,lunchIn:lunch?lunch.end:null,timeOut:nowHHMM(),breaks:extraBreaks};
    setSession(null);
    addMutation.mutate(payload, {
      onSuccess: (saved) => showToast(`Clocked out · ${fmt(calcHours(saved))} logged`),
      onError:   () => showToast("Clock-out saved locally — sync failed."),
    });
  }

  const totalBreaksInSession=session?session.breaks.reduce((a,b)=>a+b.mins,0):0;
  const sessionNetMins=session&&!session.onBreak?Math.floor((Date.now()-new Date(session.timeInISO).getTime())/60000)-totalBreaksInSession:0;
  const timerDisplay=session?(session.onBreak?elapsed(session.breakStartISO):elapsed(session.timeInISO)):"00:00:00";

  async function handleManualSubmit(){
    if(!form.date||!form.timeIn||!form.timeOut){showToast("Date, Time In and Time Out required.");return;}
    const payload={date:form.date,timeIn:form.timeIn,lunchOut:form.lunchOut||null,lunchIn:form.lunchIn||null,timeOut:form.timeOut,breaks:[]};
    try{
      if(editId){
        await updateMutation.mutateAsync({ id: editId, payload });
        setEditId(null);showToast("Entry updated.");
      }else{
        await addMutation.mutateAsync(payload);
        showToast("Entry logged.");
      }
      setForm({date:todayStr(),timeIn:"",lunchOut:"",lunchIn:"",timeOut:""});
    }catch(err){showToast(err.message||"Failed to save entry — is the backend running?");console.error(err);}
  }

  function handleEdit(e){setEditId(e.id);setForm({date:e.date,timeIn:e.timeIn||"",lunchOut:e.lunchOut||"",lunchIn:e.lunchIn||"",timeOut:e.timeOut||""});setTab("manual");}

  async function handleDelete(id){
    try{
      await deleteMutation.mutateAsync(id);
      showToast("Entry removed.");
    }catch(err){showToast("Failed to delete — is the backend running?");console.error(err);}
  }

  async function handleExportCsv(){
    try{
      await api.exportCsv();
      showToast("CSV downloaded.");
    }catch(err){showToast("Export failed.");console.error(err);}
  }

  const totalWorked=entries.reduce((s,e)=>s+calcHours(e),0);
  const totalTarget=FISCAL_MONTHS.reduce((s,m)=>s+m.targetHrs,0);
  const delta=totalWorked-totalTarget;
  const now=new Date();
  const curMeta=FISCAL_MONTHS.find(m=>{const mm=["january","february","march","april","may","june","july","august","september","october","november","december"];return m.year===now.getFullYear()&&m.label.toLowerCase()===mm[now.getMonth()];});
  const curHrs=curMeta?entries.filter(e=>getMonthKey(e.date)===curMeta.key).reduce((s,e)=>s+calcHours(e),0):0;
  const weekStart=(()=>{const d=new Date(),day=d.getDay(),diff=d.getDate()-day+(day===0?-6:1);const m=new Date(d);m.setDate(diff);return m.toISOString().split("T")[0];})();
  const weekEnd=(()=>{const d=new Date(weekStart+"T00:00:00");d.setDate(d.getDate()+4);return d.toISOString().split("T")[0];})();
  const weekHrs=entries.filter(e=>e.date>=weekStart&&e.date<=weekEnd).reduce((s,e)=>s+calcHours(e),0);
  const filtered=filterMonth==="all"?entries:entries.filter(e=>getMonthKey(e.date)===filterMonth);

  function weekGroups(ents){
    const sorted=[...ents].sort((a,b)=>a.date.localeCompare(b.date)),weeks={};
    sorted.forEach(e=>{const d=new Date(e.date+"T00:00:00"),day=d.getDay(),diff=d.getDate()-day+(day===0?-6:1);const mon=new Date(d);mon.setDate(diff);const wk=mon.toISOString().split("T")[0];if(!weeks[wk])weeks[wk]=[];weeks[wk].push(e);});
    return Object.entries(weeks).sort((a,b)=>a[0].localeCompare(b[0]));
  }
  const wg=weekGroups(filtered);

  const mStats=FISCAL_MONTHS.map(m=>{const me=entries.filter(e=>getMonthKey(e.date)===m.key),w=me.reduce((s,e)=>s+calcHours(e),0);return{...m,worked:w,delta:w-m.targetHrs};});
  let rt=0;const mTally=mStats.map(m=>{rt+=m.delta;return{...m,rt};});

  const prev=form.timeIn&&form.timeOut?calcHours({...form,lunchOut:form.lunchOut||null,lunchIn:form.lunchIn||null,breaks:[]}):null;

  return(
    <div className="aw">
      <div className="topbar">
        <div className="tl">
          <div className="tlogo"><div className="tmark"><svg viewBox="0 0 14 14" fill="none"><rect x="1.5" y="1.5" width="4.5" height="4.5" rx="1" fill="#111"/><rect x="8" y="1.5" width="4.5" height="4.5" rx="1" fill="#111"/><rect x="1.5" y="8" width="4.5" height="4.5" rx="1" fill="#111"/><rect x="8" y="8" width="4.5" height="4.5" rx="1" fill="#111" opacity=".4"/></svg></div></div>
          <span className="ttitle">GA Time Tracker</span>
          <span className="lclock">{clock}</span>
        </div>
        <div className="tr">
          <div className="uchip"><div className="uav">{user.initials}</div><div><div className="uname">{user.name}</div><div className="urole">{user.role}</div></div></div>
          <button className="lout-btn" onClick={onLogout}>Sign out</button>
        </div>
      </div>

      <div className="amain">
        <div className="srow">
          <div className={`sc ${weekHrs>=20?"sc-pos":weekHrs>=10?"sc-acc":"sc-neg"}`}>
            <div className="sl">This Week</div>
            <div className="sv">{loading?"…":fmt(weekHrs)}</div>
            <div className="ss">Total worked {fmt(weekHrs)} of 20h weekly target</div>
          </div>
          <div className={`sc ${delta>=0?"sc-pos":"sc-neg"}`}><div className="sl">YTD Balance</div><div className="sv">{delta>=0?"+":""}{fmt(Math.abs(delta))}</div><div className="ss">{delta>=0?"ahead":"behind"} schedule</div></div>
          <div className="sc"><div className="sl">This Month</div><div className="sv">{fmt(curHrs)}</div><div className="ss">{curMeta?`of ${curMeta.targetHrs}h · ${curMeta.label}`:"—"}</div></div>
          <div className="sc"><div className="sl">Sessions</div><div className="sv">{entries.length}</div><div className="ss">{session?"1 active now":"none active"}</div></div>
        </div>

        <div className="tabs">
          {[["clock-in","Clock In"],["log","Log"],["weekly","Weekly"],...(user.canManualEntry?[["manual","Manual Entry"]]:[]),["dashboard","Dashboard"]].map(([k,l])=>(
            <button key={k} className={`tab${tab===k?" active":""}`} onClick={()=>{setTab(k);if(k!=="dashboard")setDashMonth(null);}}>{l}</button>
          ))}
        </div>

        {tab==="clock-in"&&(
          <div className="ci-widget">
            <div className="ci-hdr">
              <div className="ci-hdr-ttl">Today&apos;s session</div>
              <div style={{display:"flex",alignItems:"center",gap:8,fontSize:11,color:"var(--t2)"}}>
                <div className={`sdot${session?session.onBreak?" brk":" act":""}`}/>
                {session?session.onBreak?"On break":"Active":"Not clocked in"}
              </div>
            </div>
            <div className="ci-body">
              {!session?(
                <div className="ci-idle">
                  <div className="ci-idle-msg">You are not clocked in.<br/>Your clock-in time will be stamped automatically.</div>
                  <button className="btn-ci" onClick={handleClockIn}>
                    <svg width="18" height="18" viewBox="0 0 18 18" fill="none"><circle cx="9" cy="9" r="7.5" stroke="#111" strokeWidth="1.5"/><path d="M9 5v5l3 1.8" stroke="#111" strokeWidth="1.5" strokeLinecap="round"/></svg>
                    Clock In Now
                  </button>
                  <div style={{fontSize:10,color:"var(--t3)",marginTop:14}}>Current time: <strong style={{color:"var(--t2)"}}>{nowHHMM()}</strong></div>
                </div>
              ):(
                <div className="ci-act">
                  <div className="ci-timer-blk">
                    <div className={`ci-timer${session.onBreak?" brk":""}`}>{timerDisplay}</div>
                    <div className="ci-tlabel">{session.onBreak?"break elapsed":"time elapsed"}</div>
                    <div className="ci-meta" style={{marginTop:14}}>
                      <div>Clocked in at <strong>{session.timeIn}</strong> · {session.date}</div>
                      {session.breaks.length>0&&<div style={{marginTop:4}}>Breaks taken: <span className="ol">{fmtMins(totalBreaksInSession)}</span></div>}
                      {!session.onBreak&&sessionNetMins>0&&<div style={{marginTop:4}}>Net worked: <span className="hl">{fmt(sessionNetMins/60)}</span></div>}
                    </div>
                  </div>
                  <div className="ci-actions">
                    <div className="ci-ig">
                      <div className="cic"><div className="cicl">Time In</div><div className="cicv" style={{color:"var(--acc2)"}}>{session.timeIn}</div></div>
                      <div className="cic"><div className="cicl">Breaks</div><div className="cicv" style={{color:"var(--acc3)"}}>{session.breaks.length} · {fmtMins(totalBreaksInSession)}</div></div>
                      <div className="cic"><div className="cicl">Date</div><div className="cicv">{session.date}</div></div>
                      <div className="cic"><div className="cicl">Status</div><div className="cicv" style={{color:session.onBreak?"var(--acc3)":"var(--acc2)"}}>{session.onBreak?"On break":"Working"}</div></div>
                    </div>
                    {session.breaks.length>0&&(
                      <div className="brk-log">
                        <div className="brk-log-ttl">Break log</div>
                        {session.breaks.map((b,i)=>(
                          <div className="brk-row" key={i}><span>Break {i+1} · {b.start} – {b.end}</span><span className="brd">{fmtMins(b.mins)}</span></div>
                        ))}
                      </div>
                    )}
                    <button className={`btn-brk${session.onBreak?" res":""}`} onClick={handleBreakToggle}>
                      {session.onBreak?(
                        <><svg width="12" height="12" viewBox="0 0 12 12" fill="none"><path d="M2 2h3v8H2zM7 2h3v8H7z" fill="currentColor"/></svg> Resume Work</>
                      ):(
                        <><svg width="12" height="12" viewBox="0 0 12 12" fill="none"><circle cx="6" cy="6" r="4.5" stroke="currentColor" strokeWidth="1.2"/><path d="M6 3.5v3l1.8 1" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round"/></svg> Start Break</>
                      )}
                    </button>
                    <button className="btn-co" onClick={handleClockOut}>
                      <svg width="12" height="12" viewBox="0 0 12 12" fill="none"><rect x="1.5" y="1.5" width="9" height="9" rx="1.5" stroke="currentColor" strokeWidth="1.5"/></svg>
                      Clock Out — {nowHHMM()}
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        )}

        {tab==="log"&&(
          <div>
            <div className="fr">
              <span className="sl-lbl">All entries</span>
              <select value={filterMonth} onChange={e=>setFilterMonth(e.target.value)}>
                <option value="all">All months</option>
                {FISCAL_MONTHS.map(m=><option key={m.key} value={m.key}>{m.label} {m.year}</option>)}
              </select>
              <button className="btn-sm" onClick={handleExportCsv} style={{marginLeft:"auto"}}>Export CSV</button>
            </div>
            {filtered.length===0?<div className="emp">No entries for this period.</div>:(
              <table className="etable">
                <thead><tr><th>Date</th><th>In</th><th>Lunch Out</th><th>Lunch In</th><th>Out</th><th>Breaks</th><th>Hours</th><th></th></tr></thead>
                <tbody>
                  {[...filtered].sort((a,b)=>b.date.localeCompare(a.date)).map(e=>{
                    const hrs=calcHours(e),brk=totalBreakMins(e);
                    return(<tr key={e.id}><td>{e.date}</td><td>{e.timeIn||"—"}</td><td>{e.lunchOut||"—"}</td><td>{e.lunchIn||"—"}</td><td>{e.timeOut||"—"}</td><td>{brk>0?<span className="badge bo">{fmtMins(brk)}</span>:<span style={{color:"var(--t3)"}}>—</span>}</td><td><span className={`badge ${hrs>=8?"bg":hrs>=5?"by":"br"}`}>{fmt(hrs)}</span></td><td style={{display:"flex",gap:6}}><button className="btn-sm" onClick={()=>handleEdit(e)}>Edit</button><button className="btn-sd" onClick={()=>handleDelete(e.id)}>✕</button></td></tr>);
                  })}
                </tbody>
              </table>
            )}
          </div>
        )}

        {tab==="weekly"&&(
          <div>
            <div className="fr">
              <span className="sl-lbl">Weekly view</span>
              <select value={filterMonth} onChange={e=>setFilterMonth(e.target.value)}>
                <option value="all">All months</option>
                {FISCAL_MONTHS.map(m=><option key={m.key} value={m.key}>{m.label} {m.year}</option>)}
              </select>
            </div>
            {wg.length===0?<div className="emp">No entries.</div>:(
              <div className="wblocks">
                {wg.map(([wk,ents])=>{
                  const wh=ents.reduce((s,e)=>s+calcHours(e),0),pct=Math.min((wh/20)*100,100),over=wh>20;
                  const d=new Date(wk+"T00:00:00"),end=new Date(d);end.setDate(d.getDate()+4);
                  const fd=x=>x.toLocaleDateString("en-US",{month:"short",day:"numeric"});
                  return(
                    <div key={wk} className="wblock">
                      <div className="whdr">
                        <span className="wt">{fd(d)} – {fd(end)}</span>
                        <div className="wstats">
                          <div className="wstat"><span className="wsl">worked</span><span style={{color:over?"var(--acc2)":"var(--acc)"}}>{fmt(wh)}</span></div>
                          <div className="wstat"><span className="wsl">target</span><span>20h</span></div>
                          <div className="wstat"><span className="wsl">delta</span><span style={{color:wh>=20?"var(--acc2)":"var(--red)"}}>{wh>=20?"+":""}{fmt(Math.abs(wh-20))}</span></div>
                        </div>
                      </div>
                      <div className="pbar"><div className={`pfill${over?" ov":wh<16&&wh>0?" un":""}`} style={{width:`${pct}%`}}/></div>
                      <table className="etable" style={{margin:"4px 0"}}>
                        <thead><tr><th>Date</th><th>In</th><th>Lunch Out</th><th>Lunch In</th><th>Out</th><th>Breaks</th><th>Hours</th></tr></thead>
                        <tbody>{ents.map(e=>{const brk=totalBreakMins(e);return(<tr key={e.id}><td>{e.date}</td><td>{e.timeIn||"—"}</td><td>{e.lunchOut||"—"}</td><td>{e.lunchIn||"—"}</td><td>{e.timeOut||"—"}</td><td>{brk>0?<span className="badge bo">{fmtMins(brk)}</span>:<span style={{color:"var(--t3)"}}>—</span>}</td><td><span className={`badge ${calcHours(e)>=8?"bg":"by"}`}>{fmt(calcHours(e))}</span></td></tr>);})}</tbody>
                      </table>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {tab==="manual"&&(
          <div>
            <div className="sl-lbl" style={{marginBottom:16}}>{editId?"Edit entry":"Add manual entry"}</div>
            <div className="mpanel">
              <div className="mgrid">
                <div><label className="ml">Date</label><input className="mi" type="date" value={form.date} onChange={e=>setForm(f=>({...f,date:e.target.value}))}/></div>
                <div><label className="ml">Time In</label><input className="mi" type="time" value={form.timeIn} onChange={e=>setForm(f=>({...f,timeIn:e.target.value}))}/></div>
                <div><label className="ml">Lunch Out</label><input className="mi" type="time" value={form.lunchOut} onChange={e=>setForm(f=>({...f,lunchOut:e.target.value}))}/></div>
                <div><label className="ml">Lunch In</label><input className="mi" type="time" value={form.lunchIn} onChange={e=>setForm(f=>({...f,lunchIn:e.target.value}))}/></div>
                <div><label className="ml">Time Out</label><input className="mi" type="time" value={form.timeOut} onChange={e=>setForm(f=>({...f,timeOut:e.target.value}))}/></div>
                <div style={{display:"flex",gap:8,paddingBottom:1}}>
                  <button className="btn-p" onClick={handleManualSubmit}>{editId?"Update":"Add"}</button>
                  {editId&&<button className="btn-s" onClick={()=>{setEditId(null);setForm({date:todayStr(),timeIn:"",lunchOut:"",lunchIn:"",timeOut:""});}}>Cancel</button>}
                </div>
              </div>
              {prev!==null&&<div className="mprev">Preview: <span>{fmt(prev)}</span> net worked</div>}
            </div>
          </div>
        )}

        {tab==="dashboard"&&(()=>{
          // ── order: current month first, then past (newest→oldest), then future ──
          const curIdx=curMeta?mTally.findIndex(m=>m.key===curMeta.key):-1;
          const displayOrder=curIdx>=0
            ?[mTally[curIdx],...mTally.slice(0,curIdx).reverse(),...mTally.slice(curIdx+1)]
            :mTally;

          // ── month detail view ─────────────────────────────────────────────────
          if(dashMonth){
            const selMeta=mTally.find(m=>m.key===dashMonth);
            const selEnts=entries.filter(e=>getMonthKey(e.date)===dashMonth);
            const selWeeks=weekGroups(selEnts);
            const fd=x=>x.toLocaleDateString("en-US",{month:"short",day:"numeric"});
            return(
              <div>
                {/* header */}
                <div style={{display:"flex",alignItems:"center",gap:14,marginBottom:24,flexWrap:"wrap"}}>
                  <button className="btn-sm" onClick={()=>setDashMonth(null)}>← Back</button>
                  <span style={{fontFamily:"var(--font-h)",fontSize:18,fontWeight:700,letterSpacing:"-.3px"}}>
                    {selMeta?.label} {selMeta?.year}
                  </span>
                  <span style={{fontSize:11,color:"var(--t2)"}}>
                    {fmt(selMeta?.worked||0)} worked &nbsp;·&nbsp; target {selMeta?.targetHrs}h &nbsp;·&nbsp;
                    <span style={{color:(selMeta?.delta||0)>=0?"var(--acc2)":"var(--red)"}}>
                      {(selMeta?.delta||0)>=0?"+":""}{(selMeta?.delta||0).toFixed(1)}h
                    </span>
                  </span>
                </div>

                {selWeeks.length===0
                  ?<div className="emp">No entries for this month.</div>
                  :<div className="wblocks">
                    {selWeeks.map(([wk,ents],idx)=>{
                      const wh=ents.reduce((s,e)=>s+calcHours(e),0);
                      const pct=Math.min((wh/20)*100,100),over=wh>20;
                      const wkStart=new Date(wk+"T00:00:00");
                      const wkEnd=new Date(wkStart);wkEnd.setDate(wkStart.getDate()+6);
                      return(
                        <div key={wk} className="wblock">
                          <div className="whdr">
                            <div>
                              <div style={{fontFamily:"var(--font-h)",fontSize:14,fontWeight:700,letterSpacing:".05em",textTransform:"uppercase"}}>
                                Week {idx+1}
                              </div>
                              <div style={{fontSize:10,color:"var(--t3)",marginTop:3,letterSpacing:".02em"}}>
                                {fd(wkStart)} &ndash; {fd(wkEnd)}
                              </div>
                            </div>
                            <div className="wstats">
                              <div className="wstat"><span className="wsl">worked</span><span style={{color:over?"var(--acc2)":"var(--acc)"}}>{fmt(wh)}</span></div>
                              <div className="wstat"><span className="wsl">target</span><span>20h</span></div>
                              <div className="wstat"><span className="wsl">delta</span><span style={{color:wh>=20?"var(--acc2)":"var(--red)"}}>{wh>=20?"+":""}{fmt(Math.abs(wh-20))}</span></div>
                            </div>
                          </div>
                          <div className="pbar"><div className={`pfill${over?" ov":wh<16&&wh>0?" un":""}`} style={{width:`${pct}%`}}/></div>
                          <table className="etable" style={{margin:"4px 0"}}>
                            <thead><tr><th>Date</th><th>In</th><th>Lunch Out</th><th>Lunch In</th><th>Out</th><th>Breaks</th><th>Hours</th></tr></thead>
                            <tbody>
                              {[...ents].sort((a,b)=>a.date.localeCompare(b.date)).map(e=>{
                                const brk=totalBreakMins(e);
                                return(<tr key={e.id}><td>{e.date}</td><td>{e.timeIn||"—"}</td><td>{e.lunchOut||"—"}</td><td>{e.lunchIn||"—"}</td><td>{e.timeOut||"—"}</td><td>{brk>0?<span className="badge bo">{fmtMins(brk)}</span>:<span style={{color:"var(--t3)"}}>—</span>}</td><td><span className={`badge ${calcHours(e)>=8?"bg":"by"}`}>{fmt(calcHours(e))}</span></td></tr>);
                              })}
                            </tbody>
                          </table>
                        </div>
                      );
                    })}
                  </div>
                }
              </div>
            );
          }

          // ── month grid view ───────────────────────────────────────────────────
          return(
            <div>
              <div className="sl-lbl" style={{marginBottom:16}}>Monthly performance · FY 2025–26</div>
              <div className="mgrid2">
                {displayOrder.map(m=>{
                  const pct=Math.min((m.worked/m.targetHrs)*100,100),isOver=m.worked>=m.targetHrs,isCur=curMeta?.key===m.key;
                  return(
                    <div key={m.key} className={`mcard${isCur?" cur":""}`} onClick={()=>setDashMonth(m.key)}
                      style={{cursor:"pointer"}}>
                      <div className="mcn">{m.label} {m.year}{isCur&&<span className="pbadge">now</span>}</div>
                      <div className="mch" style={{color:m.worked===0?"var(--t3)":isOver?"var(--acc2)":"var(--t1)"}}>{fmt(m.worked)}</div>
                      <div className="mcs">of {m.targetHrs}h · delta <span style={{color:m.delta>=0?"var(--acc2)":"var(--red)"}}>{m.delta>=0?"+":""}{m.delta.toFixed(1)}h</span></div>
                      <div className="mcb"><div className="pbar"><div className={`pfill${isOver?" ov":m.worked<m.targetHrs*.8&&m.worked>0?" un":""}`} style={{width:`${pct}%`}}/></div></div>
                      <div className="mcs" style={{marginTop:6}}>Running: <span style={{color:m.rt>=0?"var(--acc2)":"var(--red)"}}>{m.rt>=0?"+":""}{m.rt.toFixed(1)}h</span></div>
                    </div>
                  );
                })}
              </div>
              <div className="div"/>
              <div className="s3">
                <div className="sc"><div className="sl">Months w/ Data</div><div className="sv">{mTally.filter(m=>m.worked>0).length} / 12</div></div>
                <div className="sc sc-acc"><div className="sl">Best Month</div><div className="sv" style={{fontSize:16}}>{mTally.reduce((b,m)=>m.worked>b.worked?m:b,mTally[0]).label}</div><div className="ss">{fmt(mTally.reduce((b,m)=>m.worked>b.worked?m:b,mTally[0]).worked)}</div></div>
                <div className="sc"><div className="sl">Avg / Session</div><div className="sv">{entries.length>0?fmt(totalWorked/entries.length):"—"}</div><div className="ss">{entries.length} sessions</div></div>
              </div>
            </div>
          );
        })()}
      </div>
      {toast&&<div className="toast">{toast}</div>}
    </div>
  );
}

function GATimeTracker() {
  const [user,    setUser]    = useState(null);
  const [booting, setBooting] = useState(true);

  useEffect(() => {
    // On page refresh: if ga_user exists in localStorage, try to recover access
    // token via the rt httpOnly cookie before rendering anything.
    const saved = localStorage.getItem("ga_user");
    // Always resolve through a promise so setState is never called synchronously
    Promise.resolve(saved ? tryRefresh() : false).then(result => {
      if (result && saved) {
        const base    = JSON.parse(saved);
        const updated = typeof result === "object" ? { ...base, ...result } : base;
        localStorage.setItem("ga_user", JSON.stringify(updated));
        setUser(updated);
      } else {
        clearUser();
      }
      setBooting(false);
    });
  }, []);

  function login(u)  { localStorage.setItem("ga_user", JSON.stringify(u)); setUser(u); }
  function logout()  { api.logout(); setUser(null); }

  if (booting) return null;

  return (
    <>
      <style>{S}</style>
      {user
        ? <MainApp user={user} onLogout={logout}/>
        : <LoginPage onLogin={login}/>
      }
    </>
  );
}

export default GATimeTracker;
