"use client";
import {Download,Share,PlusSquare} from "lucide-react";
import {useEffect,useRef,useState} from "react";
import {usePreferences} from "./Preferences";

type InstallPrompt = Event & {
 prompt:()=>Promise<unknown>;
 userChoice:Promise<{outcome:"accepted"|"dismissed"}>;
};
type Platform = "ios"|"android"|null;

type InstallWindow=Window&{__ntAdminInstallPrompt?:InstallPrompt};
export function useInstallApp(admin=false){
 const [platform,setPlatform]=useState<Platform>(null);
 const [installed,setInstalled]=useState(false);
 const [help,setHelp]=useState(false);
 const [busy,setBusy]=useState(false);
 const deferred=useRef<InstallPrompt|null>(null);
 const attempt=useRef(false);
 useEffect(()=>{
  const ua=navigator.userAgent;
  const ios=/iPad|iPhone|iPod/i.test(ua)||(/Macintosh/i.test(ua)&&navigator.maxTouchPoints>1);
  setPlatform(ios?"ios":/Android/i.test(ua)?"android":null);
  const standalone=window.matchMedia("(display-mode: standalone)");
  const update=()=>setInstalled(attempt.current||standalone.matches||(navigator as Navigator&{standalone?:boolean}).standalone===true);
  const capture=(event:Event)=>{if(!/Android/i.test(ua)||ios)return;event.preventDefault();deferred.current=event as InstallPrompt;};
  const onInstalled=()=>{attempt.current=true;deferred.current=null;setInstalled(true);setHelp(false);};
  update();
  window.addEventListener("beforeinstallprompt",capture);
  window.addEventListener("appinstalled",onInstalled);
  standalone.addEventListener("change",update);
  return ()=>{window.removeEventListener("beforeinstallprompt",capture);window.removeEventListener("appinstalled",onInstalled);standalone.removeEventListener("change",update);};
 },[]);
 const install=async()=>{
  const early=window as InstallWindow;
  const prompt=deferred.current??(admin?early.__ntAdminInstallPrompt:null);
  if(!prompt){setHelp(v=>!v);return;}
  deferred.current=null;if(admin)delete early.__ntAdminInstallPrompt;setBusy(true);setHelp(false);
  try{await prompt.prompt();const choice=await prompt.userChoice;if(choice.outcome==="accepted"){attempt.current=true;setInstalled(true);}}
  catch{setHelp(true);}
  finally{setBusy(false);}
 };
 return {platform,installed,help,busy,install};
}

export function InstallAppAction({visible,app,admin=false}:{visible:boolean;app:ReturnType<typeof useInstallApp>;admin?:boolean}){
 const {t}=usePreferences();
 const {platform,installed,help,busy,install}=app;
 if(!visible||!platform||installed)return null;
 const helpId=admin?"nt-admin-install-help":"nt-install-help";
 return <div className={admin?"ad-install-app":"nt-install-app"}>
  <button type="button" className={admin?"ad-btn ad-install-button":"nt-install-button"} onClick={install} disabled={busy} aria-expanded={help} aria-controls={help?helpId:undefined}>
   <Download size={18}/>{admin?t("تثبيت تطبيق الإدارة","Install admin app"):t("تثبيت التطبيق","Install app")}
  </button>
  {help&&<div id={helpId} className={admin?"ad-install-help":"nt-install-help"} role="status">
   {platform==="ios"?<><p>{t("افتح الموقع في Safari، ثم اضغط على زر المشاركة.","Open the website in Safari, then tap Share.")} <Share size={15}/></p><p>{t("اختر إضافة إلى الشاشة الرئيسية، وفعّل فتح كتطبيق ويب إذا ظهر الخيار، ثم اضغط إضافة.","Choose Add to Home Screen, enable Open as Web App if offered, then tap Add.")} <PlusSquare size={15}/></p></>:<p>{t("افتح الموقع في Chrome، ثم من قائمة المتصفح اختر تثبيت التطبيق أو إضافة إلى الشاشة الرئيسية.","Open the website in Chrome, then choose Install app or Add to Home screen from the browser menu.")}</p>}
  </div>}
 </div>;
}

export function InstallApp({visible}:{visible:boolean}){const app=useInstallApp();return <InstallAppAction visible={visible} app={app}/>;}
