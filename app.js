(() => {
  const $ = id => document.getElementById(id);
  const video = $('video'), canvas = $('view'), ctx = canvas.getContext('2d', {willReadFrequently:true});
  const threshold = $('threshold'), motion = $('motion');
  let stream = null, raf = 0, previous = null, points = [], events = [], checkpoints = new Set();
  let running = false, startAt = 0, elapsed = 0, lastRobot = null, lastTurn = 'WAITING', frameTimes = [], lastCrossAt = 0;
  const width = canvas.width, height = canvas.height;
  function log(message) {
    const stamp = new Date().toLocaleTimeString([], {hour:'2-digit', minute:'2-digit', second:'2-digit'});
    events.unshift({time:stamp, seconds:running ? ((performance.now()-startAt)/1000).toFixed(2) : elapsed.toFixed(2), team:$('teamName').value.trim(), message});
    events = events.slice(0,100);
    $('events').innerHTML = events.map(e=>`<div class="event"><span class="eventtime">${e.time}</span><span>${escapeHtml(e.message)}</span></div>`).join('');
  }
  function escapeHtml(s){return s.replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));}
  const checkpointYs = () => $('checkpointCount').value.split(',').filter(Boolean).map(Number).map(n=>Math.round(height*n));
  function setCameraState(on){$('cameraState').textContent=on?'Camera connected':'Camera offline';$('liveDot').classList.toggle('live',on);$('feed').classList.toggle('active',on);$('startBtn').disabled=!on;}
  async function cameras(){try{const list=await navigator.mediaDevices.enumerateDevices();$('cameraSelect').innerHTML='<option value="">Default camera</option>'+list.filter(d=>d.kind==='videoinput').map((d,i)=>`<option value="${escapeHtml(d.deviceId)}">${escapeHtml(d.label||`Camera ${i+1}`)}</option>`).join('');}catch{}}
  async function connect(){
    try{
      if(!navigator.mediaDevices?.getUserMedia) throw new Error('Camera access requires localhost or a secure browser context.');
      if(stream) stream.getTracks().forEach(t=>t.stop());
      const id=$('cameraSelect').value;
      stream=await navigator.mediaDevices.getUserMedia({video:{...(id?{deviceId:{exact:id}}:{}),width:{ideal:960},height:{ideal:600}},audio:false});
      video.srcObject=stream; await video.play();
      await new Promise(resolve=>{if(video.readyState>=2)resolve();else video.onloadeddata=resolve;});
      previous=null;setCameraState(true);$('connectBtn').textContent='Reconnect';log('Camera connected');cameras();cancelAnimationFrame(raf);frame();
    }catch(e){log(`Camera error: ${e.message}`);alert(`Could not start the camera. ${e.message}`);}
  }
  function detectRobot(data){
    const n=width*height, seen=new Uint8Array(n), active=new Uint8Array(n), sens=Number(motion.value);
    if(previous) for(let i=0,p=0;i<n;i++,p+=4){active[i]=Math.abs(data[p]-previous[p])+Math.abs(data[p+1]-previous[p+1])+Math.abs(data[p+2]-previous[p+2])>sens*3?1:0;}
    previous=new Uint8ClampedArray(data);
    let best=null,bestArea=0;
    for(let seed=0;seed<n;seed++){
      if(!active[seed]||seen[seed])continue;
      const stack=[seed];seen[seed]=1;let area=0,sx=0,sy=0,minX=width,minY=height,maxX=0,maxY=0;
      while(stack.length){const p=stack.pop(),x=p%width,y=(p/width)|0;area++;sx+=x;sy+=y;if(x<minX)minX=x;if(x>maxX)maxX=x;if(y<minY)minY=y;if(y>maxY)maxY=y;
        const ns=[x? p-1:-1,x<width-1?p+1:-1,y?p-width:-1,y<height-1?p+width:-1];for(const q of ns)if(q>=0&&active[q]&&!seen[q]){seen[q]=1;stack.push(q);}}
      if(area>=18&&area<width*height*.12&&area>bestArea){bestArea=area;best={x:sx/area,y:sy/area,area,minX,minY,maxX,maxY};}
    }
    return best;
  }
  function lineAt(data,y){let sum=0,count=0;const x0=Math.floor(width*.06),x1=Math.ceil(width*.94),stride=2;for(let x=x0;x<x1;x+=stride){const p=(y*width+x)*4,l=.299*data[p]+.587*data[p+1]+.114*data[p+2];if(l<Number(threshold.value)){sum+=x;count++;}}return count>=3?sum/count:null;}
  function updateCheckpoint(robot){if(!robot)return;const now=performance.now(), ys=checkpointYs();for(let i=0;i<ys.length;i++){if(checkpoints.has(i)||!lastRobot)continue;const crossed=(lastRobot.y<ys[i]&&robot.y>=ys[i])||(lastRobot.y>ys[i]&&robot.y<=ys[i]);if(crossed&&now-lastCrossAt>500){checkpoints.add(i);lastCrossAt=now;log(`Checkpoint ${i+1} crossed`);$('checkpointValue').innerHTML=`${checkpoints.size} <small style="font-size:13px;color:#8da0ad">/ ${ys.length}</small>`;}}}
  function paint(data,robot){
    ctx.putImageData(new ImageData(data,width,height),0,0);
    ctx.save();ctx.lineWidth=2;
    for(const y of checkpointYs()){ctx.setLineDash([7,7]);ctx.strokeStyle='#f6c66caa';ctx.beginPath();ctx.moveTo(0,y);ctx.lineTo(width,y);ctx.stroke();ctx.setLineDash([]);ctx.fillStyle='#f6c66c';ctx.font='12px system-ui';ctx.fillText('CP',10,y-6);}
    // Draw a sparse line centerline sample so the overlay remains readable when the track branches.
    for(let y=0;y<height;y+=8){const x=lineAt(data,y);if(x!==null){ctx.fillStyle='#80efc2';ctx.fillRect(x-1,y-1,3,3);}}
    if(points.length>1){ctx.strokeStyle='#77baff';ctx.lineWidth=3;ctx.beginPath();points.forEach((p,i)=>i?ctx.lineTo(p.x,p.y):ctx.moveTo(p.x,p.y));ctx.stroke();}
    if(robot){ctx.strokeStyle='#80efc2';ctx.lineWidth=2;ctx.strokeRect(robot.minX,robot.minY,robot.maxX-robot.minX,robot.maxY-robot.minY);ctx.fillStyle='#80efc2';ctx.beginPath();ctx.arc(robot.x,robot.y,6,0,Math.PI*2);ctx.fill();}
    ctx.restore();
  }
  function frame(){
    if(!stream||video.readyState<2){raf=requestAnimationFrame(frame);return;}
    frameTimes.push(performance.now());while(frameTimes.length&&frameTimes[0]<performance.now()-1000)frameTimes.shift();
    ctx.drawImage(video,0,0,width,height);let image;try{image=ctx.getImageData(0,0,width,height);}catch{raf=requestAnimationFrame(frame);return;}
    const robot=detectRobot(image.data);paint(image.data,robot);
    if(robot){
      $('robotValue').textContent='TRACKING';$('robotSub').textContent=`${Math.round(robot.x)}, ${Math.round(robot.y)} Â· motion blob`;
      if(!running&&lastRobot&&Math.hypot(robot.x-lastRobot.x,robot.y-lastRobot.y)>12){running=true;startAt=performance.now()-elapsed*1000;$('runBadge').textContent='RUNNING';$('startBtn').disabled=true;$('stopBtn').disabled=false;log('Movement detected Â· timer started');}
      if(points.length===0||Math.hypot(robot.x-points.at(-1).x,robot.y-points.at(-1).y)>3)points.push({x:robot.x,y:robot.y,t:performance.now()});if(points.length>1200)points.shift();
      updateCheckpoint(robot);
      const lx=lineAt(image.data,Math.max(0,Math.min(height-1,Math.round(robot.y))));if(lx!==null){const dx=Math.round(robot.x-lx);$('deviationValue').textContent=`${Math.abs(dx)} px ${dx<0?'L':'R'}`;}
      if(lastRobot){const dx=robot.x-lastRobot.x;if(Math.abs(dx)>4){const turn=dx<0?'LEFT':'RIGHT';if(turn!==lastTurn){lastTurn=turn;}}else if(lastTurn!=='STRAIGHT'){lastTurn='STRAIGHT';}}
      lastRobot=robot;
    } else {$('robotValue').textContent='SEARCHING';$('robotSub').textContent='Waiting for motion';}
    if(running){elapsed=(performance.now()-startAt)/1000;$('timeValue').textContent=formatTime(elapsed);}
    $('frameInfo').textContent=`${frameTimes.length} FPS Â· ${width} Ã— ${height} Â· ${lastTurn}`;
    raf=requestAnimationFrame(frame);
  }
  function formatTime(s){const m=Math.floor(s/60),sec=s%60;return `${String(m).padStart(2,'0')}:${sec.toFixed(2).padStart(5,'0')}`;}
  function start(){if(!stream||running)return;running=true;startAt=performance.now()-elapsed*1000;$('runBadge').textContent='RUNNING';$('startBtn').disabled=true;$('stopBtn').disabled=false;log('Run started manually');}
  function stop(){if(!running)return;elapsed=(performance.now()-startAt)/1000;running=false;$('runBadge').textContent='FINISHED';$('timeValue').textContent=formatTime(elapsed);$('startBtn').disabled=!stream;$('stopBtn').disabled=true;log(`Run finished Â· ${formatTime(elapsed)} Â· ${checkpoints.size} checkpoints`);}
  function reset(){running=false;elapsed=0;points=[];checkpoints.clear();lastRobot=null;previous=null;lastTurn='WAITING';$('runBadge').textContent='READY';$('timeValue').textContent='00:00.00';$('robotValue').textContent='SEARCHING';$('robotSub').textContent='Waiting for motion';$('deviationValue').textContent='â€”';$('checkpointValue').innerHTML=`0 <small style="font-size:13px;color:#8da0ad">/ ${checkpointYs().length}</small>`;$('startBtn').disabled=!stream;$('stopBtn').disabled=true;events=[];$('events').innerHTML='<div class="empty">Events from your next run will appear here.</div>';log('Run reset');}
  function exportCsv(){const rows=[['team_name','elapsed_seconds','local_time','event'],...events.slice().reverse().map(e=>[e.team,e.seconds,e.time,e.message])];const csv=rows.map(row=>row.map(v=>`"${String(v).replaceAll('"','""')}"`).join(',')).join('\r\n');const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([csv],{type:'text/csv'}));a.download='line-follower-run.csv';a.click();URL.revokeObjectURL(a.href);}
  $('connectBtn').addEventListener('click',connect);$('startBtn').addEventListener('click',start);$('stopBtn').addEventListener('click',stop);$('resetBtn').addEventListener('click',reset);$('exportBtn').addEventListener('click',exportCsv);
  $('stopBtn').disabled=true;
  threshold.addEventListener('input',()=> $('thresholdOut').value=threshold.value);motion.addEventListener('input',()=> $('motionOut').value=motion.value);
  $('checkpointCount').addEventListener('change',()=>{$('checkpointValue').innerHTML=`${checkpoints.size} <small style="font-size:13px;color:#8da0ad">/ ${checkpointYs().length}</small>`;});
  const teamName=$('teamName');try{teamName.value=localStorage.getItem('lf-team-name')||'';}catch{}
  teamName.addEventListener('input',()=>{try{localStorage.setItem('lf-team-name',teamName.value);}catch{}});
  $('cameraSelect').addEventListener('change',()=>{if(stream)connect();});navigator.mediaDevices?.addEventListener?.('devicechange',cameras);cameras();
})();

