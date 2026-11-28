(() => {
  const $ = id => document.getElementById(id);
  const video = $('video'), canvas = $('view'), ctx = canvas.getContext('2d', {willReadFrequently:true});
  const W=canvas.width,H=canvas.height,SW=W/2,SH=H/2;
  let stream=null,raf=0,lastFrame=null,robotMarker=null,markerPickMode=false,arenaImage=null;
  let points=[],events=[],checkpoints=new Set(),frameTimes=[],lastRobot=null,currentRobot=null;
  let running=false,finished=false,recoveryMode=false,startAt=0,elapsed=0,legStartElapsed=0,lastCheckpointIndex=0;
  let lastCrossAt=0,lastRobotMoveAt=0,lastStallAt=0,lossActive=false,losses=0,maxDeviation=0,deviationWarnings=0,lastDeviationAt=0;
  const threshold=$('threshold'),tolerance=$('tolerance');
  const nowElapsed=()=>running?(performance.now()-startAt)/1000:elapsed;
  const checkpointYs=()=>$('checkpointCount').value.split(',').filter(Boolean).map(n=>Math.round(H*Number(n)));
  const finishY=()=>Math.round(H*Number($('finishY').value)/100);
  function safeText(s){return String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));}
  function formatTime(s){s=Math.max(0,s||0);const m=Math.floor(s/60),sec=s%60;return `${String(m).padStart(2,'0')}:${sec.toFixed(2).padStart(5,'0')}`;}
  function log(message){
    const entry={time:new Date().toLocaleTimeString([],{hour:'2-digit',minute:'2-digit',second:'2-digit'}),seconds:nowElapsed().toFixed(2),team:$('teamName').value.trim(),message};
    events.unshift(entry);events=events.slice(0,300);
    $('events').innerHTML=events.map(e=>`<div class="event"><span class="eventtime">${e.time}</span><span>${safeText(e.message)}</span></div>`).join('');
  }
  function updateControls(){
    const setup=!!stream&&!!robotMarker&&!!arenaImage&&!running&&!finished;
    $('startBtn').disabled=!setup;$('pickMarkerBtn').disabled=!stream||running||finished;$('arenaBtn').disabled=!stream||running||finished;
    $('beginRecoveryBtn').disabled=!running||recoveryMode;$('recoverBtn').disabled=!running||!recoveryMode;$('manualFinishBtn').disabled=!running;$('dqBtn').disabled=!running;
    $('reportBtn').disabled=!finished;$('csvBtn').disabled=!events.length;
    $('setupState').textContent=recoveryMode?'RECOVERY MODE Â· race clock continues':running?'Race clock is running':finished?'Run complete Â· reset to begin another':'Capture arena and select robot marker';
    if(!running&&!finished)$('runBadge').textContent=arenaImage&&robotMarker?'READY':'SETUP';
  }
  function paintCameraState(on){$('cameraState').textContent=on?'Camera connected':'Camera offline';$('liveDot').classList.toggle('live',on);$('feed').classList.toggle('active',on);updateControls();}
  async function refreshCameras(){try{const devices=await navigator.mediaDevices.enumerateDevices();const old=$('cameraSelect').value;$('cameraSelect').innerHTML='<option value="">Default camera</option>'+devices.filter(d=>d.kind==='videoinput').map((d,i)=>`<option value="${safeText(d.deviceId)}">${safeText(d.label||`Camera ${i+1}`)}</option>`).join('');$('cameraSelect').value=old;}catch{}}
  async function connect(){
    try{
      if(!navigator.mediaDevices?.getUserMedia)throw new Error('Camera access requires localhost or a secure browser context.');
      if(stream)stream.getTracks().forEach(t=>t.stop());
      const id=$('cameraSelect').value;stream=await navigator.mediaDevices.getUserMedia({video:{...(id?{deviceId:{exact:id}}:{}),width:{ideal:960},height:{ideal:600}},audio:false});
      video.srcObject=stream;await video.play();await new Promise(resolve=>{if(video.readyState>=2)resolve();else video.onloadeddata=resolve;});
      lastFrame=null;paintCameraState(true);$('connectBtn').textContent='Reconnect camera';log('Camera connected');await refreshCameras();cancelAnimationFrame(raf);frame();
    }catch(e){log(`Camera error: ${e.message}`);alert(`Could not start the camera. ${e.message}`);}
  }
  function rgbToHsv(r,g,b){r/=255;g/=255;b/=255;const hi=Math.max(r,g,b),lo=Math.min(r,g,b),d=hi-lo;let h=0;if(d){if(hi===r)h=60*(((g-b)/d)%6);else if(hi===g)h=60*((b-r)/d+2);else h=60*((r-g)/d+4);}if(h<0)h+=360;return {h,s:hi===0?0:d/hi*100,v:hi*100};}
  function sampleMarker(data,x,y){let hueX=0,hueY=0,sat=0,val=0,n=0;for(let yy=Math.max(0,y-4);yy<=Math.min(H-1,y+4);yy++)for(let xx=Math.max(0,x-4);xx<=Math.min(W-1,x+4);xx++){const p=(yy*W+xx)*4,hsv=rgbToHsv(data[p],data[p+1],data[p+2]);if(hsv.s<35)continue;const rad=hsv.h*Math.PI/180;hueX+=Math.cos(rad);hueY+=Math.sin(rad);sat+=hsv.s;val+=hsv.v;n++;}if(!n)return null;return {h:(Math.atan2(hueY,hueX)*180/Math.PI+360)%360,s:sat/n,v:val/n};}
  function detectRobot(data){
    if(!robotMarker)return null;
    const mask=new Uint8Array(SW*SH),seen=new Uint8Array(SW*SH),tol=Number(tolerance.value);
    for(let y=0;y<SH;y++){let p=(y*2*W)*4;for(let x=0;x<SW;x++,p+=8){const h=rgbToHsv(data[p],data[p+1],data[p+2]);let dh=Math.abs(h.h-robotMarker.h);dh=Math.min(dh,360-dh);if(dh<=tol&&h.s>=Math.max(28,robotMarker.s*.36)&&h.v>=Math.max(16,robotMarker.v*.3))mask[y*SW+x]=1;}}
    const candidates=[];
    for(let seed=0;seed<mask.length;seed++){if(!mask[seed]||seen[seed])continue;const stack=[seed];seen[seed]=1;let area=0,sx=0,sy=0,minX=SW,minY=SH,maxX=0,maxY=0;
      while(stack.length){const q=stack.pop(),x=q%SW,y=(q/SW)|0;area++;sx+=x;sy+=y;if(x<minX)minX=x;if(x>maxX)maxX=x;if(y<minY)minY=y;if(y>maxY)maxY=y;const ns=[x?q-1:-1,x<SW-1?q+1:-1,y?q-SW:-1,y<SH-1?q+SW:-1];for(const k of ns)if(k>=0&&mask[k]&&!seen[k]){seen[k]=1;stack.push(k);}}
      if(area>=7&&area<SW*SH*.06){const c={x:sx/area*2,y:sy/area*2,area,minX:minX*2,minY:minY*2,maxX:maxX*2,maxY:maxY*2};let score=area;if(lastRobot){const d=Math.hypot(c.x-lastRobot.x,c.y-lastRobot.y);score-=d*2.4;}candidates.push({c,score});}}
    candidates.sort((a,b)=>b.score-a.score);return candidates[0]?.c||null;
  }
  function lineAt(data,y){let sum=0,count=0;for(let x=Math.floor(W*.06);x<W*.94;x+=2){const p=(y*W+x)*4,l=.299*data[p]+.587*data[p+1]+.114*data[p+2];if(l<Number(threshold.value)){sum+=x;count++;}}return count>=4?sum/count:null;}
  function crossing(a,b,y){return a&&((a.y<y&&b.y>=y)||(a.y>y&&b.y<=y));}
  function recordCheckpoint(i){checkpoints.add(i);lastCheckpointIndex=Math.max(lastCheckpointIndex,i+1);lastCheckpointElapsed=nowElapsed();legStartElapsed=lastCheckpointElapsed;log(`Checkpoint ${i+1} crossed Â· leg timer reset`);$('checkpointValue').textContent=`${checkpoints.size} / ${checkpointYs().length}`;}
  let lastCheckpointElapsed=0;
  function inspectRacePosition(robot){
    if(!running||recoveryMode||!lastRobot)return;
    const ys=checkpointYs(),now=performance.now();
    for(let i=0;i<ys.length;i++)if(!checkpoints.has(i)&&crossing(lastRobot,robot,ys[i])&&now-lastCrossAt>450){lastCrossAt=now;recordCheckpoint(i);}
    if(crossing(lastRobot,robot,finishY())){log('Finish line crossed Â· race time stopped automatically');finishRun('FINISHED');}
    const xline=lineAt(lastFrame,Math.max(0,Math.min(H-1,Math.round(robot.y))));if(xline!==null){const dev=Math.abs(robot.x-xline);maxDeviation=Math.max(maxDeviation,dev);$('deviationValue').textContent=`${Math.round(dev)} px ${robot.x<xline?'L':'R'}`;if(dev>75&&performance.now()-lastDeviationAt>1800){lastDeviationAt=performance.now();deviationWarnings++;log(`Large line deviation Â· ${Math.round(dev)} px`);}}
    const moved=Math.hypot(robot.x-lastRobot.x,robot.y-lastRobot.y);if(moved>3)lastRobotMoveAt=performance.now();
    if(performance.now()-lastRobotMoveAt>5000&&performance.now()-lastStallAt>8000){lastStallAt=performance.now();log('Possible stall Â· robot marker stayed nearly still for 5 seconds');}
  }
  function paint(data,robot){
    ctx.putImageData(new ImageData(data,W,H),0,0);ctx.save();
    for(const y of checkpointYs()){ctx.setLineDash([8,7]);ctx.lineWidth=2;ctx.strokeStyle='#f4c467d0';ctx.beginPath();ctx.moveTo(0,y);ctx.lineTo(W,y);ctx.stroke();ctx.setLineDash([]);ctx.fillStyle='#f4c467';ctx.font='bold 12px system-ui';ctx.fillText('CP',12,y-6);}
    const fy=finishY();ctx.setLineDash([10,6]);ctx.strokeStyle='#ff858b';ctx.lineWidth=3;ctx.beginPath();ctx.moveTo(0,fy);ctx.lineTo(W,fy);ctx.stroke();ctx.setLineDash([]);ctx.fillStyle='#ff858b';ctx.fillText('FINISH',W-55,fy-7);
    for(let y=0;y<H;y+=8){const x=lineAt(data,y);if(x!==null){ctx.fillStyle='#64ddb0';ctx.fillRect(x-1.5,y-1.5,3,3);}}
    if(points.length>1){ctx.strokeStyle='#5ba8ff';ctx.lineWidth=4;ctx.beginPath();points.forEach((p,i)=>i?ctx.lineTo(p.x,p.y):ctx.moveTo(p.x,p.y));ctx.stroke();}
    if(robot){ctx.strokeStyle='#64ddb0';ctx.lineWidth=3;ctx.strokeRect(robot.minX,robot.minY,robot.maxX-robot.minX,robot.maxY-robot.minY);ctx.fillStyle='#64ddb0';ctx.beginPath();ctx.arc(robot.x,robot.y,7,0,Math.PI*2);ctx.fill();}
    if(markerPickMode){ctx.fillStyle='#fff';ctx.strokeStyle='#1769bd';ctx.lineWidth=3;ctx.beginPath();ctx.arc(W/2,H/2,16,0,Math.PI*2);ctx.stroke();ctx.fillText('CLICK THE ROBOT COLOR MARKER',W/2+23,H/2);}
    ctx.restore();
  }
  function frame(){
    if(!stream||video.readyState<2){raf=requestAnimationFrame(frame);return;}
    const now=performance.now();frameTimes.push(now);while(frameTimes.length&&frameTimes[0]<now-1000)frameTimes.shift();ctx.drawImage(video,0,0,W,H);let image;try{image=ctx.getImageData(0,0,W,H);}catch{raf=requestAnimationFrame(frame);return;}lastFrame=image.data;
    const robot=detectRobot(image.data);paint(image.data,robot);currentRobot=robot;
    if(robot){
      $('robotValue').textContent=recoveryMode?'RECOVERY MODE':'MARKER LOCKED';$('robotValue').className='value '+(recoveryMode?'amber':'green');$('robotSub').textContent=recoveryMode?'Robot found Â· wait for judge to resume':`Center ${Math.round(robot.x)}, ${Math.round(robot.y)} Â· color target`;
      if(lossActive){lossActive=false;log('Robot marker reacquired Â· race timer continued');}
      if(running&&!recoveryMode){inspectRacePosition(robot);if(!points.length||Math.hypot(robot.x-points.at(-1).x,robot.y-points.at(-1).y)>2){points.push({x:robot.x,y:robot.y});if(points.length>5000)points.shift();}}
      if(lastRobot&&Math.hypot(robot.x-lastRobot.x,robot.y-lastRobot.y)>3)lastRobotMoveAt=now;
      lastRobot=robot;
    }else{
      $('robotValue').textContent=robotMarker?'MARKER NOT VISIBLE':'NOT LOCKED';$('robotValue').className='value '+(robotMarker?'amber':'');$('robotSub').textContent=running?'Race clock continues Â· retrieval does not pause time':'Choose a bright, unique robot marker';
      if(running&&!lossActive&&lastRobot){lossActive=true;losses++;recoveryMode=true;log('Robot marker lost Â· recovery mode enabled; timer continues');updateControls();}
    }
    if(running){elapsed=nowElapsed();$('timeValue').textContent=formatTime(elapsed);$('segmentValue').textContent=`${recoveryMode?'Recovery':'Current leg'} Â· ${formatTime(elapsed-legStartElapsed)}`;}
    $('frameInfo').textContent=`${frameTimes.length} FPS Â· ${W} Ã— ${H} Â· ${robot?'robot marker visible':'marker not detected'}`;
    raf=requestAnimationFrame(frame);
  }
  function captureArena(){if(!lastFrame)return;const shot=document.createElement('canvas');shot.width=W;shot.height=H;shot.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(lastFrame),W,H),0,0);arenaImage=shot.toDataURL('image/jpeg',.9);log('Arena reference photo captured');updateControls();}
  function startRun(){if(!stream||!robotMarker||!arenaImage||running||finished)return;running=true;recoveryMode=false;elapsed=0;startAt=performance.now();legStartElapsed=0;lastCheckpointElapsed=0;lastCheckpointIndex=0;checkpoints.clear();points=[];lastCrossAt=0;lastRobotMoveAt=performance.now();lastStallAt=0;losses=0;deviationWarnings=0;maxDeviation=0;lastDeviationAt=0;lastRobot=currentRobot;log(`Run started${$('teamName').value.trim()?` Â· ${$('teamName').value.trim()}`:''}`);updateControls();}
  function finishRun(state){if(!running)return;elapsed=nowElapsed();running=false;finished=true;$('runBadge').textContent=state;$('timeValue').textContent=formatTime(elapsed);log(`${state} Â· ${formatTime(elapsed)} Â· ${checkpoints.size} checkpoints`);updateControls();}
  function beginRecovery(){if(!running||recoveryMode)return;recoveryMode=true;log(`Recovery started Â· return robot to checkpoint ${lastCheckpointIndex||'start'} Â· race clock continues`);updateControls();}
  function recover(){if(!running||!recoveryMode)return;recoveryMode=false;legStartElapsed=nowElapsed();lastRobot=currentRobot;lastRobotMoveAt=performance.now();lossActive=false;log(`Resumed at checkpoint ${lastCheckpointIndex||'start'} Â· leg clock reset Â· race clock continued`);updateControls();}
  function reset(){running=false;finished=false;recoveryMode=false;elapsed=0;legStartElapsed=0;lastCheckpointElapsed=0;lastCheckpointIndex=0;checkpoints.clear();points=[];lastRobot=null;currentRobot=null;lossActive=false;losses=0;maxDeviation=0;deviationWarnings=0;arenaImage=null;$('runBadge').textContent='SETUP';$('timeValue').textContent='00:00.00';$('robotValue').textContent=robotMarker?'MARKER LOCKED':'NOT LOCKED';$('robotValue').className='value';$('robotSub').textContent=robotMarker?'Ready for arena photo':'Choose its color marker';$('deviationValue').textContent='â€”';$('checkpointValue').textContent=`0 / ${checkpointYs().length}`;$('segmentValue').textContent='Current leg Â· 00:00';events=[];$('events').innerHTML='<div class="empty">Setup and race events will appear here.</div>';log('New run setup');updateControls();}
  function clickCanvas(e){if(!markerPickMode||!lastFrame)return;const r=canvas.getBoundingClientRect(),x=Math.max(0,Math.min(W-1,Math.round((e.clientX-r.left)/r.width*W))),y=Math.max(0,Math.min(H-1,Math.round((e.clientY-r.top)/r.height*H)));const sample=sampleMarker(lastFrame,x,y);if(!sample){log('Marker selection failed Â· choose a saturated, bright color patch');return;}robotMarker=sample;markerPickMode=false;$('markerState').textContent='COLOR TARGET SET';$('markerState').style.color='var(--green)';$('pickMarkerBtn').textContent='Reselect robot marker';$('robotValue').textContent='MARKER LOCKED';$('robotValue').className='value green';$('robotSub').textContent=`Hue ${Math.round(sample.h)}Â° Â· click a distinctive sticker`;log(`Robot marker color selected Â· hue ${Math.round(sample.h)}Â°`);updateControls();}
  function csvExport(){const rows=[['team_name','elapsed_seconds','event_time','run_status','event'],...events.slice().reverse().map(e=>[e.team,e.seconds,e.time,$('runBadge').textContent,e.message])];const csv=rows.map(row=>row.map(v=>`"${String(v??'').replaceAll('"','""')}"`).join(',')).join('\r\n');download(csv,`${fileStem()}-events.csv`,'text/csv');}
  function fileStem(){return ($('teamName').value.trim()||'line-follower-run').replace(/[^a-z0-9_-]+/gi,'_').slice(0,50);}
  function download(text,name,type){const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([text],{type}));a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1500);}
  function loadImage(src){return new Promise((resolve,reject)=>{const im=new Image();im.onload=()=>resolve(im);im.onerror=reject;im.src=src;});}
  async function createReport(){
    if(!arenaImage){alert('Capture an arena reference photo before starting the run.');return;}
    const arena=await loadImage(arenaImage),trail=document.createElement('canvas');trail.width=1200;trail.height=750;const t=trail.getContext('2d');t.drawImage(arena,0,0,1200,750);t.save();t.scale(1200/W,750/H);if(points.length>1){t.strokeStyle='#1c8df2';t.lineWidth=5;t.beginPath();points.forEach((p,i)=>i?t.lineTo(p.x,p.y):t.moveTo(p.x,p.y));t.stroke();}for(const y of checkpointYs()){t.strokeStyle='#efac2c';t.lineWidth=2;t.setLineDash([9,8]);t.beginPath();t.moveTo(0,y);t.lineTo(W,y);t.stroke();}t.strokeStyle='#df4755';t.setLineDash([12,7]);t.lineWidth=4;t.beginPath();t.moveTo(0,finishY());t.lineTo(W,finishY());t.stroke();t.restore();t.fillStyle='#081a2b';t.fillRect(0,710,1200,40);t.fillStyle='#fff';t.font='bold 18px system-ui';t.fillText('Blue = robot path   Amber = checkpoints   Red = finish line',24,737);const pathImage=trail.toDataURL('image/png');
    const analysis=document.createElement('canvas');analysis.width=1200;analysis.height=700;const a=analysis.getContext('2d');a.fillStyle='#f3f7fc';a.fillRect(0,0,1200,700);a.fillStyle='#12365b';a.fillRect(0,0,1200,112);a.fillStyle='#fff';a.font='700 36px system-ui';a.fillText('RUN REVIEW',40,51);a.font='20px system-ui';a.fillText(`${$('teamName').value.trim()||'Team name not entered'} Â· ${$('runBadge').textContent}`,40,84);
    const boxes=[['RACE TIME',formatTime(elapsed),'#1976d2'],['CHECKPOINTS',`${checkpoints.size} / ${checkpointYs().length}`,'#b67800'],['MAX DEVIATION',`${Math.round(maxDeviation)} px`,maxDeviation>75?'#bf3442':'#168765'],['MARKER LOSSES',String(losses),losses?'#bf3442':'#168765']];boxes.forEach((b,i)=>{const x=40+(i%2)*560,y=145+Math.floor(i/2)*106;a.fillStyle='#fff';a.strokeStyle='#d3dfeb';a.lineWidth=2;a.beginPath();a.roundRect(x,y,520,82,13);a.fill();a.stroke();a.fillStyle='#68798b';a.font='bold 15px system-ui';a.fillText(b[0],x+20,y+29);a.fillStyle=b[2];a.font='bold 28px system-ui';a.fillText(b[1],x+20,y+63);});
    a.fillStyle='#12365b';a.font='bold 20px system-ui';a.fillText('POSSIBLE ISSUES TO REVIEW',40,390);
    const issues=[];if(deviationWarnings)issues.push(`${deviationWarnings} large line-deviation warning(s)`);if(losses)issues.push(`Robot marker was not visible ${losses} time(s); race clock kept running`);if(events.some(e=>e.message.includes('Possible stall')))issues.push('Possible stall warning recorded');if($('runBadge').textContent==='DISQUALIFIED')issues.push('Disqualified by judge');if(!issues.length)issues.push('No tracking warnings recorded; review the trajectory image for line-following quality.');
    issues.slice(0,5).forEach((txt,i)=>{const y=425+i*48;a.fillStyle=i===0&&deviationWarnings||losses?'#fff0f0':'#eaf7f2';a.fillRect(40,y,1100,38);a.fillStyle=i===0&&deviationWarnings||losses?'#b83c4a':'#167653';a.beginPath();a.arc(61,y+19,7,0,Math.PI*2);a.fill();a.fillStyle='#26394d';a.font='16px system-ui';a.fillText(txt,82,y+25);});a.fillStyle='#6a7c90';a.font='13px system-ui';a.fillText('Vision-based flags are estimates, not proof of a robot fault.',40,677);const analysisImage=analysis.toDataURL('image/png');
    const html=`<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${safeText($('teamName').value||'Line follower')} run report</title><style>body{font:16px system-ui;margin:0;background:#edf3f9;color:#17283b}.wrap{max-width:1050px;margin:30px auto;padding:0 18px}.card{background:white;border:1px solid #d3dfeb;border-radius:14px;padding:18px;margin:14px 0}h1{color:#173d65}img{display:block;width:100%;border-radius:9px}p{color:#53667b}a{color:#1769bd}</style></head><body><main class="wrap"><h1>${safeText($('teamName').value||'Team name not entered')} Â· Run report</h1><p>Status: ${safeText($('runBadge').textContent)} Â· Race time: ${formatTime(elapsed)}</p><section class="card"><h2>1 Â· Arena before run</h2><img alt="Arena reference captured before run" src="${arenaImage}"></section><section class="card"><h2>2 Â· Robot trajectory</h2><img alt="Run trajectory with checkpoint and finish guides" src="${pathImage}"></section><section class="card"><h2>3 Â· Performance and possible mistakes</h2><img alt="Color-coded run review and warnings" src="${analysisImage}"><p>Amber marks checkpoints, blue marks the path and red marks the finish. Warnings are based on pixel thresholds and marker visibility; confirm them against race video before judging.</p></section><section class="card"><h2>Event log</h2><ol>${events.slice().reverse().map(e=>`<li>${safeText(e.seconds)} s Â· ${safeText(e.message)}</li>`).join('')}</ol></section></main></body></html>`;
    download(html,`${fileStem()}-report.html`,'text/html');
  }
  $('connectBtn').addEventListener('click',connect);$('pickMarkerBtn').addEventListener('click',()=>{markerPickMode=true;$('pickMarkerBtn').textContent='Click a robot marker';log('Marker selection armed Â· click the robot sticker in the camera view');});
  canvas.addEventListener('click',clickCanvas);$('arenaBtn').addEventListener('click',captureArena);$('startBtn').addEventListener('click',startRun);$('beginRecoveryBtn').addEventListener('click',beginRecovery);$('recoverBtn').addEventListener('click',recover);$('manualFinishBtn').addEventListener('click',()=>finishRun('MANUAL STOP'));$('dqBtn').addEventListener('click',()=>finishRun('DISQUALIFIED'));$('resetBtn').addEventListener('click',reset);
  $('csvBtn').addEventListener('click',csvExport);$('reportBtn').addEventListener('click',()=>createReport().catch(e=>{console.error(e);alert('Could not create the visual report.');}));
  threshold.addEventListener('input',()=> $('thresholdOut').value=threshold.value);tolerance.addEventListener('input',()=> $('toleranceOut').value=`${tolerance.value}Â°`);
  $('finishY').addEventListener('input',()=>{$('finishOut').value=`${$('finishY').value}%`;});$('checkpointCount').addEventListener('change',()=>{$('checkpointValue').textContent=`${checkpoints.size} / ${checkpointYs().length}`;});
  $('cameraSelect').addEventListener('change',()=>{if(stream)connect();});navigator.mediaDevices?.addEventListener?.('devicechange',refreshCameras);
  $('themeBtn').addEventListener('click',()=>{const light=document.body.dataset.theme!=='light';document.body.dataset.theme=light?'light':'dark';$('themeBtn').textContent=light?'â— Dark':'â˜¼ Light';try{localStorage.setItem('lf-theme',light?'light':'dark');}catch{}});
  const team=$('teamName');try{team.value=localStorage.getItem('lf-team-name')||'';document.body.dataset.theme=localStorage.getItem('lf-theme')||'dark';}catch{};$('themeBtn').textContent=document.body.dataset.theme==='light'?'â— Dark':'â˜¼ Light';team.addEventListener('input',()=>{try{localStorage.setItem('lf-team-name',team.value);}catch{}});
  refreshCameras();updateControls();
})();

