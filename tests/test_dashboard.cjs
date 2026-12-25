const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const elements=new Map();
function element(id){if(!elements.has(id))elements.set(id,{id,value:'',disabled:false,textContent:'',style:{},replaceChildren(...children){this.children=children;},classList:{toggle(){}},addEventListener(type,fn){this[type]=fn;},getBoundingClientRect(){return {width:640,height:300};},getContext(){return new Proxy({},{get:()=>()=>{}});}});return elements.get(id);}
const context={BoardControls:require("../dist/board-controls.js"),document:{getElementById:element,createElement:()=>({}),addEventListener(){},hidden:false},window:{isSecureContext:true,addEventListener(){},devicePixelRatio:1},navigator:{serial:{addEventListener(){}}},ResizeObserver:class{observe(){}},setInterval(){},setTimeout,clearTimeout,TextEncoder,TextDecoder,console};
vm.createContext(context);vm.runInContext(fs.readFileSync(__dirname+'/../dist/app.js','utf8'),context);
const run=code=>vm.runInContext(code,context);
const telemetry={type:'telemetry',protocol:3,threshold_c:45,temperature_c:25,device_name:'<Left motor>',usb_name:'<Left motor>',device_id:'test123',usb_name_supported:true,motor_enabled:false};
run('port={writable:{}}');
context.packet=JSON.stringify(telemetry);run('receive(packet)');
assert.equal(element('deviceIdentity').textContent,'<Left motor> · test123');
assert.equal(element('deviceName').value,'<Left motor>');assert.equal(element('rename').disabled,false);
run('nameDirty=true');element('deviceName').value='Editing';run('receive(packet)');assert.equal(element('deviceName').value,'Editing');
for(const change of [{motor_enabled:true},{usb_name_supported:false},{restarting:true}]){
 context.packet=JSON.stringify({...telemetry,...change});run('receive(packet)');
 if(change.restarting)assert.equal(element('start').disabled,true);else assert.equal(element('rename').disabled,true);
}
run('lastSeen=0;controls()');assert.equal(element('rename').disabled,true);
console.log('PASS name display, edit preservation, motion/compatibility/stale gating, restart interlock');

context.packet=JSON.stringify({...telemetry,board:'Other MCU / driver',current_available:true,current_a:0.25,capabilities:{resolutions:{full:1,quarter:4},full_steps_per_revolution:400,min_speed_sps:10,max_speed_sps:80,shutdown_c:70}});run('receive(packet)');
assert.equal(element('boardLabel').textContent,'Other MCU / driver');
assert.equal(element('current').textContent,'0.25 A');
assert.deepEqual(Array.from(element('resolution').children,x=>x.value),['full','quarter']);
element('resolution').value='quarter';element('steps').value='1600';element('speed').value='40';element('mode').value='steps';run('updateEstimate()');
assert.match(element('moveEstimate').textContent,/1600 quarter steps = 360.0°/);
assert.equal(element('speed').max,80);assert.equal(element('shutdown').textContent,'70°C · fixed');
console.log('PASS alternate board capabilities, quarter-step estimates and measured current');
context.packet=JSON.stringify({...telemetry,capabilities:{max_speed_sps:400,acceleration_supported:true,min_acceleration_sps2:10,max_acceleration_sps2:1000,default_acceleration_sps2:100},profile_speed_sps:200,late_steps:2,max_step_lateness_us:500});run('receive(packet)');
assert.equal(element('speed').max,400);assert.equal(element('acceleration').disabled,false);
assert.equal(element('acceleration').value,100);assert.match(element('timingStatus').textContent,/2 late steps/);
context.packet=JSON.stringify(telemetry);run('receive(packet)');assert.equal(element('speed').max,100);assert.equal(element('acceleration').disabled,true);
console.log('PASS new acceleration/speed capabilities and old-firmware fallback');
context.packet=JSON.stringify({...telemetry,capabilities:{song_supported:true}});run('receive(packet)');
assert.equal(element('demoSong').disabled,false);assert.equal(element('playSong').disabled,true);
run("loadedSong={hex:'b8016400',notes:1,duration:100};controls()");assert.equal(element('playSong').disabled,false);
context.packet=JSON.stringify({...telemetry,capabilities:{song_supported:true},alarm_active:true});run('receive(packet)');assert.equal(element('playSong').disabled,true);assert.equal(element('stopSong').disabled,false);
context.packet=JSON.stringify(telemetry);run('receive(packet)');assert.equal(element('demoSong').disabled,true);
console.log('PASS song capability, file selection and alarm gating');

assert.equal(elements.has('hotAlert'),false);
console.log('PASS tone-only dashboard has no speech controls');

context.packet=JSON.stringify({...telemetry,capabilities:{max_speed_sps:null,acceleration_supported:true}});run('receive(packet)');
context.packet=JSON.stringify({type:'telemetry',compact:true,protocol:3,temperature_c:32,motor_enabled:true});run('receive(packet)');
assert.equal(element('speed').max,'');assert.equal(element('deviceIdentity').textContent,'<Left motor> · test123');
console.log('PASS compact motion telemetry preserves board capabilities and identity');

const modern={...telemetry,motor_power_ready:false,pd_voltage_requested:5,led_color:'green',winding_current_a:[0.2,-0.3],capabilities:{resolutions:{full:1,half:2,quarter:4,eighth:8,sixteenth:16},led_colors:['off','red','green','blue'],pd_voltages:[5,9,12,15,20]}};
context.packet=JSON.stringify(modern);run('receive(packet)');
assert.equal(element('hardwarePanel').hidden,false);
assert.equal(element('start').disabled,true);
assert.equal(element('applyPd').disabled,false);
assert.match(element('currentHint').textContent,/Winding A 0.20 A · B -0.30 A/);
context.packet=JSON.stringify({...modern,motor_power_ready:true});run('receive(packet)');
assert.equal(element('start').disabled,false);
context.packet=JSON.stringify({...modern,motor_enabled:true,motor_power_ready:true});run('receive(packet)');
assert.equal(element('applyPd').disabled,true);assert.equal(element('applyLed').disabled,false);
run('lastSeen=0;controls()');assert.equal(element('applyPd').disabled,true);assert.equal(element('applyLed').disabled,true);
console.log('PASS DRV8825 RGB/current controls, power settling, motion and stale gating');

// Exercise the quick start with the same receive/controls path as the full bench.
context.URL = URL;
context.location = { href: "https://example.test/motor-bench.html?setup=nema17" };
context.history = { replaceState() {} };
context.document.body = { classList: { add() {}, remove() {} }, dataset: {} };
context.document.querySelectorAll = () => [];
const kitScript = fs.readFileSync(__dirname + "/../dist/kit-setup.js", "utf8");
const kitBoard = {
 ...modern, board_id: "rp2040_drv8825_pd",
 capabilities: { ...modern.capabilities, full_steps_per_revolution: 200 },
};
const step = () => context.document.body.dataset.kitStep;
function receiveKit(fields) {
 context.packet = JSON.stringify({ ...kitBoard, ...fields });
 run("receive(packet)");
}
vm.runInContext(kitScript, context);
assert.equal(step(), "connect");
assert.equal(element("mode").value, "steps");
assert.equal(element("steps").value, "20");
assert.equal(element("speed").value, "40");
receiveKit({ motor_power_ready: false });
assert.equal(step(), "power");
assert.equal(element("start").disabled, true);
receiveKit({ motor_power_ready: true, alarm_active: true });
assert.equal(element("start").disabled, true);
receiveKit({ motor_power_ready: true });
assert.equal(step(), "move");
assert.equal(element("start").disabled, false);
receiveKit({ motor_power_ready: true, motor_enabled: true });
receiveKit({ motor_power_ready: true, steps_executed: 20, stop_reason: "Step move complete" });
assert.equal(step(), "done");
run("lastSeen=0;controls()");
assert.equal(step(), "connect");
assert.equal(element("start").disabled, true);
receiveKit({ board_id: "rp2040_drv8452_nema23" });
assert.equal(context.window.kitSetup, undefined);
assert.ok(run("port"), "Leaving the guide retains the connected port");
console.log("PASS quick start presets, power, alarm, completion, stale telemetry and board fallback");

context.packet=JSON.stringify({...telemetry, threshold_c:undefined, board_id:'ch32x035_ss8812t_nema17',
  capabilities:{pd_override_above_v:9,pd_voltages:[9,12,15,20]}, pd_voltage_requested:12, motor_power_ready:true});
run('receive(packet)');
assert.equal(element('threshold').disabled,true);
assert.equal(element('apply').disabled,true);
assert.equal(element('pdVoltage').disabled,false);
assert.equal(element('pdVoltage').value,12);
assert.equal(element('pdVoltage').children[2].textContent,'15 V · Dangerous');
console.log('PASS CH32 fixed alarm and motor voltage choices');
const ch17Speed={...telemetry, board_id:'ch32x035_ss8812t_nema17',capabilities:{
  max_speed_rpm:800,max_speed_sps:10666.667,full_steps_per_revolution:200,resolutions:{full:1,half:2,quarter:4}
}};
context.packet=JSON.stringify(ch17Speed);run('receive(packet)');
for(const [resolution,max] of [['quarter',10666.667],['half',5333.333],['full',2666.667]]){
 element('resolution').value=resolution;
 element('speed').value=11000;
 element('resolution').input();
 assert.equal(element('speed').max,max);
 assert.equal(element('speed').value,max);
 assert.equal(element('speed').step,'0.001');
}
console.log('PASS CH32 800 RPM command bounds on the motor bench');

// Simulated Web Serial connection failure diagnostics and retry recovery.
(async () => {
  const benchHtml = fs.readFileSync(__dirname + "/../dist/motor-bench.html", "utf8");
  const kitCss = fs.readFileSync(__dirname + "/../dist/kit-setup.css", "utf8");
  assert.match(benchHtml, /id="connectError"[^>]*role="alert"/);
  assert.match(benchHtml, /id="connectErrorTitle"/);
  assert.match(benchHtml, /id="connectErrorGuidance"/);
  assert.match(benchHtml, /id="connectErrorDetail"/);
  const connIdx = benchHtml.indexOf('class="connection"');
  const errIdx = benchHtml.indexOf('id="connectError"');
  assert.ok(connIdx > 0 && errIdx > connIdx && errIdx - connIdx < 400, "connectError must appear right next to Connect board / connection bar");
  assert.doesNotMatch(kitCss, /#connectError/, "guided setup must not hide #connectError");

  function createBenchContext(platform) {
    const els = new Map();
    function el(id) {
      if (!els.has(id)) {
        els.set(id, {
          id,
          value: "",
          disabled: false,
          hidden: id === "connectError" || id === "connectErrorDetail",
          textContent: "",
          style: {},
          replaceChildren(...children) { this.children = children; },
          classList: { toggle() {} },
          addEventListener(type, fn) { this[type] = fn; },
          getBoundingClientRect() { return { width: 640, height: 300 }; },
          getContext() { return new Proxy({}, { get: () => () => {} }); },
        });
      }
      return els.get(id);
    }
    const ctx = {
      BoardControls: require("../dist/board-controls.js"),
      document: {
        getElementById: el,
        createElement: () => ({}),
        addEventListener() {},
        querySelectorAll: () => [],
        body: { classList: { add() {}, remove() {} }, dataset: {} },
        hidden: false,
      },
      window: { isSecureContext: true, addEventListener() {}, devicePixelRatio: 1 },
      navigator: {
        platform,
        userAgent: platform.includes("Linux")
          ? "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/131.0.0.0"
          : "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0.0.0",
        serial: { addEventListener() {}, requestPort: async () => { throw new Error("stub"); } },
      },
      URL,
      location: { href: "https://example.test/motor-bench.html?setup=nema17" },
      history: { replaceState() {} },
      ResizeObserver: class { observe() {} },
      setInterval() {},
      setTimeout,
      clearTimeout,
      TextEncoder,
      TextDecoder,
      console,
    };
    vm.createContext(ctx);
    vm.runInContext(kitScript, ctx);
    vm.runInContext(fs.readFileSync(__dirname + "/../dist/app.js", "utf8"), ctx);
    return { ctx, el, run: code => vm.runInContext(code, ctx) };
  }

  function makeFakePort({ onOpen, onSetSignals, onWrite } = {}) {
    let closed = false;
    let releaseRead;
    const chunks = [];
    const pushLine = line => {
      const encoded = new TextEncoder().encode(line + "\n");
      if (releaseRead) {
        const resolve = releaseRead;
        releaseRead = null;
        resolve({ value: encoded, done: false });
      } else {
        chunks.push(encoded);
      }
    };
    const fakePort = {
      get closed() { return closed; },
      async open(opts) {
        if (onOpen) return onOpen(opts);
      },
      async setSignals(signals) {
        if (onSetSignals) return onSetSignals(signals);
      },
      readable: {
        getReader() {
          return {
            async read() {
              if (chunks.length) return { value: chunks.shift(), done: false };
              return new Promise(resolve => { releaseRead = resolve; });
            },
            async cancel() {
              if (releaseRead) {
                const resolve = releaseRead;
                releaseRead = null;
                resolve({ value: undefined, done: true });
              }
            },
            releaseLock() {},
          };
        },
      },
      writable: {
        getWriter() {
          return {
            async write(bytes) {
              const text = new TextDecoder().decode(bytes).trim();
              if (onWrite) await onWrite(JSON.parse(text), pushLine);
            },
            releaseLock() {},
          };
        },
      },
      async close() { closed = true; },
    };
    return fakePort;
  }

  const { ctx, el, run: runBench } = createBenchContext("Linux x86_64");

  // 1. Chooser cancellation
  const cancelErr = Object.assign(new Error("No port selected by the user."), { name: "NotFoundError" });
  ctx.navigator.serial.requestPort = async () => { throw cancelErr; };
  await runBench("connect()");
  assert.equal(el("connectError").hidden, false);
  assert.match(el("state").textContent, /no board selected/i);
  assert.match(el("connectErrorTitle").textContent, /cancel/i);
  assert.match(el("connectErrorDetail").textContent, /NotFoundError: No port selected by the user\./);
  assert.equal(el("connect").disabled, false);

  // 2. Generic Linux open failure -> mentions both busy/monitor AND possible permissions + getfacl + udev
  const openErr = Object.assign(new Error("Failed to open serial port."), { name: "NetworkError" });
  ctx.navigator.serial.requestPort = async () => makeFakePort({ onOpen: async () => { throw openErr; } });
  await runBench("connect()");
  assert.equal(el("connectError").hidden, false);
  assert.match(el("state").textContent, /could not open/i);
  assert.match(el("connectErrorTitle").textContent, /open/i);
  assert.match(el("connectErrorGuidance").textContent, /serial monitor/i);
  assert.match(el("connectErrorGuidance").textContent, /permission|read\/write access/i);
  assert.match(el("connectErrorGuidance").textContent, /getfacl/i);
  assert.match(el("connectErrorGuidance").textContent, /udev/i);
  assert.match(el("connectErrorGuidance").textContent, /TAG\+="uaccess"/);
  assert.match(el("connectErrorDetail").textContent, /NetworkError: Failed to open serial port\./);
  assert.equal(el("connect").disabled, false);

  // 3. Post-open handshake failure -> cleanup runs, explanation stays visible, retry allowed without reload
  const silentPort = makeFakePort({
    onWrite(cmd, pushLine) {
      if (cmd.cmd === "status") {
        pushLine(JSON.stringify({ type: "ack", id: cmd.id, ok: false, error: "Handshake rejected by bootloader" }));
      }
    },
  });
  ctx.navigator.serial.requestPort = async () => silentPort;
  await runBench("connect()");
  assert.equal(silentPort.closed, true, "failed handshake must close opened port during cleanup");
  assert.equal(runBench("port"), null);
  assert.equal(el("connectError").hidden, false, "explanation must stay visible after disconnect cleanup");
  assert.match(el("state").textContent, /did not answer/i);
  assert.match(el("connectErrorTitle").textContent, /opened.*not respond/i);
  assert.match(el("connectErrorDetail").textContent, /Handshake rejected by bootloader/);
  assert.equal(el("connect").disabled, false, "user must be able to retry without reloading");

  // 4. Successful retry clears the prior error and connects cleanly
  const healthyPort = makeFakePort({
    onWrite(cmd, pushLine) {
      if (cmd.cmd === "status") {
        pushLine(JSON.stringify({ ...kitBoard, motor_power_ready: false }));
        pushLine(JSON.stringify({ type: "ack", id: cmd.id, ok: true }));
      }
    },
  });
  ctx.navigator.serial.requestPort = async () => healthyPort;
  await runBench("connect()");
  assert.ok(runBench("port"), "retry must succeed without reloading");
  assert.equal(el("connectError").hidden, true, "successful retry must hide prior error");
  assert.equal(el("connectErrorTitle").textContent, "");
  assert.equal(el("connectErrorGuidance").textContent, "");
  assert.equal(el("connectErrorDetail").textContent, "");
  assert.equal(el("state").textContent, "Connected");
  assert.equal(el("connect").textContent, "Disconnect");
  console.log("PASS Web Serial connect failure diagnostics (chooser cancel, Linux open permissions, post-open handshake cleanup, retry clear)");
})().catch(err => {
  console.error(err);
  process.exit(1);
});
