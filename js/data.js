// Shared data + helpers for CVE AR Globe (vendor HQ table, categories, snapshot, NVD normalizer, icon drawing)
/* ---------------- Vendor HQ locations ---------------- */
const HQ = {
  microsoft:["Redmond, WA, US",47.642,-122.137], apple:["Cupertino, CA, US",37.335,-122.009], google:["Mountain View, CA, US",37.422,-122.084],
  android:["Mountain View, CA, US",37.422,-122.084], cisco:["San Jose, CA, US",37.409,-121.953], f5:["Seattle, WA, US",47.606,-122.333],
  checkpoint:["Tel Aviv, IL",32.067,34.794], arista:["Santa Clara, CA, US",37.391,-121.975], zyxel:["Hsinchu, TW",24.786,121.001],
  linux:["San Francisco, CA, US (Linux Foundation)",37.774,-122.419], acronis:["Schaffhausen, CH",47.697,8.635], gitlab:["San Francisco, CA, US",37.782,-122.393],
  ibm:["Armonk, NY, US",41.108,-73.72], totolink:["Shenzhen, CN",22.543,114.058], rocketgenius:["Blacksburg, VA, US",37.229,-80.414],
  nuuo:["Taipei, TW",25.033,121.565], moxa:["New Taipei, TW",25.012,121.465], planet:["New Taipei, TW",25.062,121.458],
  cohesity:["San Jose, CA, US",37.338,-121.886], mongodb:["New York, NY, US",40.754,-73.985], webkul:["Noida, IN",28.535,77.391],
  icinga:["Nuremberg, DE",49.452,11.077], paessler:["Nuremberg, DE",49.46,11.06], fortinet:["Sunnyvale, CA, US",37.388,-122.028],
  paloaltonetworks:["Santa Clara, CA, US",37.382,-121.962], ivanti:["South Jordan, UT, US",40.562,-111.929], citrix:["Fort Lauderdale, FL, US",26.122,-80.137],
  oracle:["Austin, TX, US",30.267,-97.743], sap:["Walldorf, DE",49.306,8.642], vmware:["Palo Alto, CA, US",37.401,-122.146], broadcom:["Palo Alto, CA, US",37.41,-122.15],
  adobe:["San Jose, CA, US",37.331,-121.894], mozilla:["San Francisco, CA, US",37.789,-122.389], dlink:["Taipei, TW",25.078,121.575], "d-link":["Taipei, TW",25.078,121.575],
  "tp-link":["Shenzhen, CN",22.53,113.94], tp_link:["Shenzhen, CN",22.53,113.94], netgear:["San Jose, CA, US",37.37,-121.92], qnap:["New Taipei, TW",25.06,121.64],
  synology:["Taipei, TW",25.06,121.52], huawei:["Shenzhen, CN",22.65,114.06], zte:["Shenzhen, CN",22.54,113.95], samsung:["Suwon, KR",37.263,127.029],
  sonicwall:["Milpitas, CA, US",37.43,-121.9], sophos:["Abingdon, UK",51.671,-1.283], juniper:["Sunnyvale, CA, US",37.41,-122.03],
  atlassian:["Sydney, AU",-33.868,151.209], jetbrains:["Prague, CZ",50.087,14.421], progress:["Burlington, MA, US",42.505,-71.196],
  solarwinds:["Austin, TX, US",30.39,-97.73], wordpress:["San Francisco, CA, US (Automattic)",37.77,-122.40], automattic:["San Francisco, CA, US",37.77,-122.40],
  apache:["Wilmington, DE, US (ASF)",39.745,-75.546], php:["(PHP Group)",null,null], siemens:["Munich, DE",48.137,11.575],
  schneider:["Rueil-Malmaison, FR",48.877,2.19], "schneider-electric":["Rueil-Malmaison, FR",48.877,2.19], rockwellautomation:["Milwaukee, WI, US",43.039,-87.906],
  hikvision:["Hangzhou, CN",30.274,120.155], dahua:["Hangzhou, CN",30.2,120.2], dahuasecurity:["Hangzhou, CN",30.2,120.2], lenovo:["Beijing, CN",39.904,116.407],
  dell:["Round Rock, TX, US",30.508,-97.678], hp:["Palo Alto, CA, US",37.41,-122.14], hpe:["Houston, TX, US",29.76,-95.37], intel:["Santa Clara, CA, US",37.388,-121.963],
  amd:["Santa Clara, CA, US",37.38,-121.97], nvidia:["Santa Clara, CA, US",37.37,-121.96], qualcomm:["San Diego, CA, US",32.896,-117.199], mediatek:["Hsinchu, TW",24.78,121.0],
  redhat:["Raleigh, NC, US",35.779,-78.638], canonical:["London, UK",51.507,-0.128], suse:["Nuremberg, DE",49.45,11.08], veeam:["Columbus, OH, US",39.961,-82.999],
  commvault:["Tinton Falls, NJ, US",40.304,-74.1], trendmicro:["Tokyo, JP",35.676,139.65], kaspersky:["Moscow, RU",55.756,37.617], eset:["Bratislava, SK",48.148,17.107],
  salesforce:["San Francisco, CA, US",37.79,-122.397], zoom:["San Jose, CA, US",37.33,-121.89], openssl:["(OpenSSL Foundation)",null,null],
  sonatype:["Fulton, MD, US",39.15,-76.92], jenkins:["(open source)",null,null], grafana:["New York, NY, US",40.72,-74.0], elastic:["San Francisco, CA, US",37.78,-122.41],
  veritas:["Santa Clara, CA, US",37.38,-121.98], connectwise:["Tampa, FL, US",27.95,-82.457], kaseya:["Miami, FL, US",25.762,-80.192], "n-able":["Burlington, MA, US",42.5,-71.2],
  wso2:["Colombo, LK",6.927,79.861], zimbra:["Frisco, TX, US",33.15,-96.82], synacor:["Buffalo, NY, US",42.886,-78.878], roundcube:["(open source)",null,null],
  tenda:["Shenzhen, CN",22.56,113.9], ruijie:["Fuzhou, CN",26.075,119.296], "h3c":["Hangzhou, CN",30.25,120.2], ubiquiti:["New York, NY, US",40.75,-73.97],
  mitel:["Ottawa, CA",45.421,-75.697], avaya:["Durham, NC, US",35.994,-78.899], sharepoint:["Redmond, WA, US",47.642,-122.137], nagios:["Saint Paul, MN, US",44.954,-93.09],
  craftcms:["Portland, OR, US",45.515,-122.678], drupal:["(open source)",null,null], joomla:["(open source)",null,null],
  xiaomi:["Beijing, CN",40.04,116.3], asus:["Taipei, TW",25.12,121.47], acer:["New Taipei, TW",25.0,121.45], gigabyte:["New Taipei, TW",25.0,121.5],
  "trend_micro":["Tokyo, JP",35.676,139.65], microfocus:["Newbury, UK",51.401,-1.323], opentext:["Waterloo, CA",43.465,-80.522], "fortra":["Eden Prairie, MN, US",44.855,-93.47],
  crushftp:["(CrushFTP)",null,null], "cleo":["Rockford, IL, US",42.27,-89.094], "sap_se":["Walldorf, DE",49.306,8.642], "vercel":["San Francisco, CA, US",37.77,-122.39]
};

/* ---------------- Categories ---------------- */
const CATS = {
  rce:      {label:"Remote code exec", short:"RCE"},
  inject:   {label:"Injection",        short:"Inject"},
  mem:      {label:"Memory corruption",short:"Memory"},
  auth:     {label:"Auth bypass",      short:"Auth"},
  privesc:  {label:"Privilege escal.", short:"PrivEsc"},
  traversal:{label:"Path traversal",   short:"Traversal"},
  crypto:   {label:"Crypto / certs",   short:"Crypto"},
  web:      {label:"XSS / CSRF",       short:"Web"},
  dos:      {label:"Denial of service",short:"DoS"}
};

/* ---------------- Snapshot (compiled Sep 23 2026) ---------------- */
// [id, vendorKey, vendorName, product, title, cat, cvss, date, exploited(true/false), kevDate|null, description]
const SNAP = [
 ["CVE-2026-85102","checkpoint","Check Point","Multiple products","Improper certificate validation","crypto",9.8,"2026-09-22",true,"2026-09-22","Improper certificate validation across multiple Check Point products. Added to CISA KEV after evidence of active exploitation."],
 ["CVE-2026-93616","checkpoint","Check Point","Multiple products","Path traversal","traversal",9.8,"2026-09-22",true,"2026-09-22","Path traversal in multiple Check Point products allowing access to files outside the intended directory. Listed in CISA KEV."],
 ["CVE-2026-93952","arista","Arista","VeloCloud Orchestrator","Improper input validation","inject",10.0,"2026-09-22",true,"2026-09-22","Improper input validation in VeloCloud Orchestrator, the SD-WAN management plane. Listed in CISA KEV as actively exploited."],
 ["CVE-2026-94127","f5","F5","BIG-IP APM","Heap-based buffer overflow","mem",9.8,"2026-09-22",true,"2026-09-22","Heap-based buffer overflow in BIG-IP Access Policy Manager. Listed in CISA KEV as actively exploited."],
 ["CVE-2026-7273","zyxel","Zyxel","GS1900 series switches","Stack-based buffer overflow","mem",8.8,"2026-09-22",true,"2026-09-22","Stack-based buffer overflow in GS1900 series managed switches. Listed in CISA KEV."],
 ["CVE-2026-76460","cisco","Cisco","Identity Services Engine","Incorrect use of privileged APIs","auth",10.0,"2026-09-18",true,"2026-09-18","Unauthenticated access to privileged APIs of the ISE management interface. Listed in CISA KEV."],
 ["CVE-2026-58704","google","Google","Pixel","Improper authorization (cellular modem)","privesc",8.8,"2026-09-18",true,"2026-09-18","Improper authorization in the Pixel cellular modem enabling adjacent privilege escalation. Listed in CISA KEV."],
 ["CVE-2026-87886","acronis","Acronis","Backup (cPanel/Plesk plugins)","Incorrect default permissions","privesc",7.8,"2026-09-18",true,"2026-09-18","Incorrect default permissions in Acronis Backup plugins for cPanel/Plesk allowing local privilege escalation. Listed in CISA KEV."],
 ["CVE-2026-53266","linux","Linux","Kernel (netfilter bridge)","Out-of-bounds write","mem",8.8,"2026-09-18",true,"2026-09-18","Out-of-bounds write in the netfilter bridge ARP rewrite path. Listed in CISA KEV."],
 ["CVE-2025-39682","linux","Linux","Kernel (TLS)","Improper check for unusual conditions","mem",7.1,"2026-09-18",true,"2026-09-18","Improper handling of zero-length TLS records in the kernel TLS implementation. Listed in CISA KEV."],
 ["CVE-2025-39964","linux","Linux","Kernel (crypto)","Race condition","mem",null,"2026-09-18",true,"2026-09-18","Race condition in the kernel crypto subsystem leading to inconsistent state. Listed in CISA KEV."],
 ["CVE-2026-76461","cisco","Cisco","Secure Email Gateway (AsyncOS)","SQL injection → root command exec","inject",9.8,"2026-09-14",true,"2026-09-14","SQL injection in AsyncOS for Secure Email Gateway lets an unauthenticated remote attacker execute commands as root. Exploited as a zero-day; added to KEV on disclosure day."],
 ["CVE-2026-85706","gitlab","GitLab","GitLab CE/EE 18.7–19.3.1","Unauthenticated path traversal","traversal",10.0,"2026-09-10",true,"2026-09-11","Path traversal (CWE-22) lets an unauthenticated user read arbitrary files from the server. Fixed in 19.1.8, 19.2.6 and 19.3.2; CISA set an emergency remediation deadline."],
 ["CVE-2026-81963","microsoft","Microsoft","Windows Update Stack","Elevation of privilege","privesc",7.8,"2026-09-08",true,null,"Windows Update Stack elevation-of-privilege vulnerability, exploited as a zero-day and patched in September 2026 Patch Tuesday."],
 ["CVE-2026-85880","microsoft","Microsoft","Windows ALPC","Elevation of privilege","privesc",7.8,"2026-09-08",true,null,"Advanced Local Procedure Call elevation-of-privilege vulnerability, exploited as a zero-day and patched in September 2026 Patch Tuesday."],
 ["CVE-2026-69730","microsoft","Microsoft","Windows DNS Server","Remote code execution","rce",9.8,"2026-09-08",false,null,"Windows DNS Server remote code execution. Rated 'exploitation more likely' by Microsoft."],
 ["CVE-2026-69854","microsoft","Microsoft","Spring Cloud Azure","Elevation of privilege","privesc",9.0,"2026-09-08",false,null,"Spring Cloud Azure elevation-of-privilege vulnerability. Rated 'exploitation more likely'."],
 ["CVE-2026-69676","microsoft","Microsoft","Windows Kerberos","Remote code execution","rce",8.8,"2026-09-08",false,null,"Windows Kerberos remote code execution. Rated 'exploitation more likely'."],
 ["CVE-2026-89788","linux","Linux","Kernel (ksmbd)","Use-after-free","mem",9.8,"2026-09-19",false,null,"Use-after-free in the in-kernel SMB server (ksmbd) leading to memory corruption."],
 ["CVE-2026-91716","google","Google","Chrome","Use-after-free","mem",9.6,"2026-09-19",false,null,"Use-after-free allowing arbitrary code execution outside the sandbox via crafted content."],
 ["CVE-2026-91738","google","Google","Chrome (ANGLE)","Graphics engine flaw","mem",9.6,"2026-09-19",false,null,"Flaw in the ANGLE graphics layer allowing code execution outside the sandbox."],
 ["CVE-2026-84609","apple","Apple","Multiple OSes","Path validation → protected file modification","privesc",9.8,"2026-09-19",false,null,"Path validation issue allowing unauthorized modification of protected system files."],
 ["CVE-2026-86881","apple","Apple","Multiple OSes","Certificate validation","crypto",9.1,"2026-09-19",false,null,"Certificate validation flaw permitting arbitrary extended-key-usage certificate issuance."],
 ["CVE-2026-84512","apple","Apple","macOS","Buffer overflow","mem",8.8,"2026-09-19",false,null,"Buffer overflow leading to unexpected system termination or kernel memory corruption."],
 ["CVE-2026-10747","ibm","IBM","MQ Appliance","Buffer overflow","mem",10.0,"2026-09-19",false,null,"Buffer overflow allowing denial of service or arbitrary code execution."],
 ["CVE-2026-81657","ibm","IBM","Guardium Data Protection","Insecure deserialization","rce",9.8,"2026-09-19",false,null,"Deserialization of untrusted data enabling unauthenticated arbitrary code execution."],
 ["CVE-2026-82967","ibm","IBM","Guardium Data Protection","Authentication bypass","auth",9.8,"2026-09-19",false,null,"Authentication bypass giving unauthenticated access to the management interface."],
 ["CVE-2026-93741","totolink","TOTOLINK","A3002MU router","Buffer overflow (submit-url)","mem",10.0,"2026-09-19",false,null,"Buffer overflow via the submit-url parameter; DoS or code execution."],
 ["CVE-2026-93742","totolink","TOTOLINK","A3002MU router","Command injection (localPin)","inject",9.9,"2026-09-19",false,null,"OS command injection through the localPin parameter."],
 ["CVE-2026-84434","rocketgenius","Rocketgenius","Gravity Forms (WordPress)","Arbitrary file upload","rce",9.8,"2026-09-19",false,null,"Unauthenticated arbitrary file upload leading to remote code execution."],
 ["CVE-2026-88622","nuuo","NUUO","Network Video Recorder","Command injection","inject",8.8,"2026-09-19",false,null,"Command injection allowing unauthorized command execution on the NVR."],
 ["CVE-2026-15579","moxa","Moxa","TN-4500B","Buffer overflow (username)","dos",8.8,"2026-09-19",false,null,"Buffer overflow via an overly long username causing denial of service."],
 ["CVE-2026-81942","planet","PLANET Technology","IGS-5225-8P2T4S switch","Command injection","inject",8.8,"2026-09-19",false,null,"Command injection in the web server allowing escalation to root."],
 ["CVE-2026-28197","cohesity","Cohesity","NetBackup Flex OS","Argument injection","inject",8.8,"2026-09-19",false,null,"Argument injection enabling root-level code execution."],
 ["CVE-2026-93759","mongodb","MongoDB","Mongoid","Query injection","inject",8.6,"2026-09-19",false,null,"Server-side JavaScript injection via crafted queries."],
 ["CVE-2026-79411","webkul","Webkul","Bagisto","Privilege escalation","privesc",8.8,"2026-09-19",false,null,"Escalation to administrator via the user-update flow."],
 ["CVE-2026-61551","icinga","Icinga","icinga2","Stack exhaustion","dos",8.6,"2026-09-19",false,null,"Deeply nested JSON exhausts the stack and crashes the service."],
 ["CVE-2023-28148","paessler","Paessler","PRTG Network Monitor","Cross-site scripting","web",7.2,"2026-09-19",false,null,"Script injection vulnerability in PRTG Network Monitor."],
 ["CVE-2026-93603","","vm2 (open source)","vm2","Sandbox escape","rce",10.0,"2026-09-19",false,null,"Sandbox escape via receiver handling allows arbitrary code execution on the host."],
 ["CVE-2026-61781","","pg_partman (open source)","pg_partman","SQL injection","inject",9.9,"2026-09-19",false,null,"SQL injection leading to database-wide compromise and OS command execution."]
];

/* ---------------- Helpers ---------------- */
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const DAY = 864e5;
const SEVC = {CRITICAL:"#FF4D5E", HIGH:"#FF9A3C", MEDIUM:"#F2CC4A", LOW:"#5BC0EB", NONE:"#9A8CF0"};
function sevOf(s){ if(s==null) return "NONE"; return s>=9?"CRITICAL":s>=7?"HIGH":s>=4?"MEDIUM":"LOW"; }
function fmtDate(d){ return d ? new Date(d+"T12:00:00Z").toLocaleDateString(undefined,{month:"short",day:"numeric",year:"numeric"}) : "—"; }
function risk(e){ return (e.cvss ?? 7) + (e.exploited ? 3 : 0) + (e.cat==="rce"||e.cat==="auth" ? .4 : 0); }

/* ---------------- Icons (canvas → data URL) ---------------- */
const iconCache = new Map();
function shapePath(ctx, cat, c, r){
  ctx.beginPath();
  const poly = (n, rot=0) => { for(let i=0;i<n;i++){ const a=rot+i*2*Math.PI/n; const x=c+r*Math.cos(a), y=c+r*Math.sin(a); i?ctx.lineTo(x,y):ctx.moveTo(x,y);} ctx.closePath(); };
  switch(cat){
    case "rce": poly(6, Math.PI/6); break;
    case "inject": poly(4, 0); break;
    case "mem": ctx.arc(c,c,r*.92,0,Math.PI*2); break;
    case "auth": ctx.moveTo(c, c-r); ctx.lineTo(c+r*.85, c-r*.6); ctx.lineTo(c+r*.75, c+r*.25); ctx.quadraticCurveTo(c+r*.5, c+r*.8, c, c+r); ctx.quadraticCurveTo(c-r*.5, c+r*.8, c-r*.75, c+r*.25); ctx.lineTo(c-r*.85, c-r*.6); ctx.closePath(); break;
    case "privesc": poly(3, -Math.PI/2); break;
    case "traversal": { const s=r*.8; ctx.rect(c-s,c-s,2*s,2*s); break; }
    case "crypto": poly(8, Math.PI/8); break;
    case "web": { const s=r*.82, k=r*.3; ctx.moveTo(c-s+k,c-s); ctx.arcTo(c+s,c-s,c+s,c+s,k); ctx.arcTo(c+s,c+s,c-s,c+s,k); ctx.arcTo(c-s,c+s,c-s,c-s,k); ctx.arcTo(c-s,c-s,c+s,c-s,k); ctx.closePath(); break; }
    case "dos": poly(5, -Math.PI/2); break;
  }
}
function glyph(ctx, cat, c, r, ink){
  ctx.strokeStyle = ink; ctx.fillStyle = ink; ctx.lineWidth = r*.13; ctx.lineCap="round"; ctx.lineJoin="round";
  const t = (s, size=.62) => { ctx.font = `700 ${r*size}px "IBM Plex Mono", ui-monospace, monospace`; ctx.textAlign="center"; ctx.textBaseline="middle"; ctx.fillText(s, c, c+r*.04); };
  switch(cat){
    case "rce": t(">_",.6); break;
    case "inject": t("{;}",.46); break;
    case "mem": t("0x",.62); break;
    case "auth": ctx.beginPath(); ctx.rect(c-r*.3,c-r*.02,r*.6,r*.46); ctx.fill(); ctx.beginPath(); ctx.arc(c,c-r*.04,r*.22,Math.PI,Math.PI*1.95); ctx.stroke(); break;
    case "privesc": ctx.beginPath(); ctx.moveTo(c,c+r*.42); ctx.lineTo(c,c-r*.08); ctx.moveTo(c-r*.22,c+r*.12); ctx.lineTo(c,c-r*.12); ctx.lineTo(c+r*.22,c+r*.12); ctx.stroke(); break;
    case "traversal": t("../",.5); break;
    case "crypto": ctx.beginPath(); ctx.arc(c-r*.22,c,r*.2,0,Math.PI*2); ctx.stroke(); ctx.beginPath(); ctx.moveTo(c-r*.02,c); ctx.lineTo(c+r*.46,c); ctx.moveTo(c+r*.3,c); ctx.lineTo(c+r*.3,c+r*.2); ctx.moveTo(c+r*.44,c); ctx.lineTo(c+r*.44,c+r*.16); ctx.stroke(); break;
    case "web": t("</>",.45); break;
    case "dos": ctx.beginPath(); ctx.moveTo(c+r*.1,c-r*.5); ctx.lineTo(c-r*.22,c+r*.06); ctx.lineTo(c+r*.02,c+r*.06); ctx.lineTo(c-r*.1,c+r*.5); ctx.lineTo(c+r*.24,c-r*.08); ctx.lineTo(c,c-r*.08); ctx.closePath(); ctx.fill(); break;
  }
}
function icon(cat, sev, px=64){
  const key = cat+sev+px; if(iconCache.has(key)) return iconCache.get(key);
  const cv = document.createElement("canvas"); cv.width = cv.height = px;
  const ctx = cv.getContext("2d"), c = px/2, r = px*.42, col = SEVC[sev];
  ctx.shadowColor = "rgba(0,0,0,.55)"; ctx.shadowBlur = px*.08;
  shapePath(ctx, cat, c, r); ctx.fillStyle = "#0B121A"; ctx.fill();
  ctx.shadowBlur = 0; ctx.lineWidth = px*.07; ctx.strokeStyle = col; ctx.stroke();
  glyph(ctx, cat, c, r, col);
  const url = cv.toDataURL(); iconCache.set(key, url); return url;
}
function ringImg(){
  const px=96, cv=document.createElement("canvas"); cv.width=cv.height=px; const ctx=cv.getContext("2d");
  ctx.beginPath(); ctx.arc(px/2,px/2,px*.44,0,Math.PI*2); ctx.lineWidth=px*.05; ctx.strokeStyle="#FF4D5E"; ctx.stroke();
  return cv.toDataURL();
}

/* ---------------- Normalize ---------------- */
function fromSnap(r){
  const [id,vk,vendor,product,title,cat,cvss,date,exploited,kev,desc] = r;
  return {id,vendorKey:vk,vendor,product,title,cat,cvss,sev:sevOf(cvss),date,exploited,kev,desc,source:"snapshot",cwe:null,vector:null,due:null,action:null};
}
function catFrom(cwe, text){
  const t = (text||"").toLowerCase();
  const map = {"CWE-78":"inject","CWE-77":"inject","CWE-89":"inject","CWE-94":"rce","CWE-917":"inject","CWE-88":"inject","CWE-20":"inject","CWE-502":"rce","CWE-434":"rce",
    "CWE-22":"traversal","CWE-23":"traversal","CWE-36":"traversal","CWE-287":"auth","CWE-288":"auth","CWE-306":"auth","CWE-862":"auth","CWE-863":"auth","CWE-285":"auth","CWE-798":"auth","CWE-639":"auth",
    "CWE-269":"privesc","CWE-266":"privesc","CWE-276":"privesc","CWE-250":"privesc","CWE-295":"crypto","CWE-347":"crypto","CWE-327":"crypto","CWE-326":"crypto",
    "CWE-79":"web","CWE-352":"web","CWE-918":"web","CWE-601":"web","CWE-400":"dos","CWE-674":"dos","CWE-770":"dos","CWE-835":"dos",
    "CWE-787":"mem","CWE-125":"mem","CWE-416":"mem","CWE-120":"mem","CWE-121":"mem","CWE-122":"mem","CWE-190":"mem","CWE-362":"mem","CWE-476":"mem","CWE-843":"mem","CWE-119":"mem"};
  if (/remote code execution|execute arbitrary code|arbitrary code execution/.test(t) && !/local/.test(t)) return "rce";
  if (cwe && map[cwe]) return map[cwe];
  if (/sql injection|command injection|injection/.test(t)) return "inject";
  if (/traversal/.test(t)) return "traversal";
  if (/cross-site|xss|csrf/.test(t)) return "web";
  if (/privilege|escalat/.test(t)) return "privesc";
  if (/authenticat|authoriz|bypass/.test(t)) return "auth";
  if (/denial of service|dos\b|crash/.test(t)) return "dos";
  if (/certificate|crypt|signature/.test(t)) return "crypto";
  return "mem";
}
function fromNVD(v){
  const c = v.cve; const d = (c.descriptions||[]).find(x=>x.lang==="en")?.value || "";
  const m = c.metrics||{};
  const mm = [m.cvssMetricV31,m.cvssMetricV30,m.cvssMetricV40].find(metrics => metrics?.length)?.[0];
  const cvss = mm?.cvssData?.baseScore ?? null;
  const cwe = (c.weaknesses||[]).flatMap(w=>w.description||[]).map(x=>x.value).find(x=>/^CWE-\d+$/.test(x)) || null;
  let vendorKey="", vendor="", product="";
  const cpe = JSON.stringify(c.configurations||[]).match(/cpe:2\.3:[aoh]:([^:]+):([^:]+)/);
  if (cpe){ vendorKey = cpe[1].toLowerCase(); vendor = cpe[1].replace(/_/g," "); product = cpe[2].replace(/_/g," "); }
  else if (c.cisaVulnerabilityName){ vendor = c.cisaVulnerabilityName.split(" ")[0]; vendorKey = vendor.toLowerCase(); }
  if (!HQ[vendorKey]) { const alt = vendorKey.replace(/[^a-z0-9]/g,""); if (HQ[alt]) vendorKey = alt; }
  const title = c.cisaVulnerabilityName || (d.split(/[.;]/)[0] || "").slice(0,90);
  const published = (c.published||"").slice(0,10);
  const kev = c.cisaExploitAdd || null;
  return {id:c.id, vendorKey, vendor: vendor ? vendor.replace(/\b\w/g,s=>s.toUpperCase()) : "Unknown vendor", product, title, cat:catFrom(cwe,d), cvss, sev:sevOf(cvss),
    date: kev && kev > published ? kev : published, published, exploited: !!kev, kev, desc:d, source:"nvd", cwe, vector:mm?.cvssData?.vectorString||null,
    due:c.cisaActionDue||null, action:c.cisaRequiredAction||null};
}


function iconCanvas(cat, sev, px = 128){
  const cv = document.createElement("canvas"); cv.width = cv.height = px;
  const ctx = cv.getContext("2d"), c = px/2, r = px*.42, col = SEVC[sev];
  shapePath(ctx, cat, c, r); ctx.fillStyle = "#0B121A"; ctx.fill();
  ctx.lineWidth = px*.08; ctx.strokeStyle = col; ctx.stroke();
  glyph(ctx, cat, c, r, col);
  return cv;
}
function ringCanvas(){
  const px = 128, cv = document.createElement("canvas"); cv.width = cv.height = px;
  const ctx = cv.getContext("2d");
  ctx.beginPath(); ctx.arc(px/2, px/2, px*.44, 0, Math.PI*2); ctx.lineWidth = px*.06; ctx.strokeStyle = "#FF4D5E"; ctx.stroke();
  return cv;
}
const SNAPSHOT_DATE = "2026-09-23";
export { HQ, CATS, SNAP, SNAPSHOT_DATE, esc, DAY, SEVC, sevOf, fmtDate, risk, icon, iconCanvas, ringCanvas, fromSnap, fromNVD };
