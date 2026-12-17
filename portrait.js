(() => {
  const canvas = document.querySelector('.portrait')
  const field = atob(window.portraitField)
  delete window.portraitField
  const motion = matchMedia('(prefers-reduced-motion: reduce)')
  const key = 'denis-portrait-intro-v1'
  let seen = false
  try { seen = sessionStorage.getItem(key) === '1' } catch {}
  if (location.search === '?intro') seen = false

  // Generate a stable, irregular point cloud. Sparse grains shed from the silhouette.
  let seed = 43
  const random = () => (seed = Math.imul(seed, 16807) >>> 0) / 4294967296
  const data = []
  for (let i = 0; i < field.length; i++) {
    const light = field.charCodeAt(i) / 255
    if (!light || random() > .65 + light * .69) continue
    const x = (i % 500 + .25 + random() * .66) / 500
    const y = (Math.floor(i / 500) + .25 + random() * .66) / 500
    const r = random()
    data.push(x, y, light, r)
    if (r < .045) {
      const spread = random() ** 2 * .21
      data.push(x + Math.sign(x - .53) * spread, y + (random() - .5) * .28,
        .14 + random() * .52, 1 + random())
    }
  }
  const points = new Float32Array(data)
  const vertex = `
    attribute vec4 grain;
    uniform vec4 phase; // time, entrance, scroll, pixel scale
    uniform vec3 mouse;
    varying vec3 color;
    void main() {
      vec2 p = grain.xy;
      float l = grain.z, r = fract(grain.w), t = phase.x;
      float dust = step(1., grain.w);
      float angle = r * 63.0;
      vec2 dir = vec2(cos(angle), sin(angle));
      float inPlace = smoothstep(.26*r + .14*p.y, .63 + .36*r, phase.y);
      float scatter = 1. - inPlace + phase.z * (.4 + r);
      // Rounded relief for the skull and nose, with shoulders closer to the back.
      vec2 q = (p - vec2(.60,.38)) * vec2(3.9,2.4);
      vec2 nose = (p - vec2(.747,.456)) * vec2(13.,10.);
      float depth = .68*max(0.,1. - dot(q,q)) + .3*exp(-dot(nose,nose)) + .14*l;
      p += (mouse.xy - .5) * (.018 + .042*depth);
      p.y += sin(t*1.35) * (.0015 + .003*smoothstep(.57,.95,p.y));
      p += (.00045 + .014*dust)*vec2(sin(t+angle),cos(.75*t+angle));
      vec2 delta = p - mouse.xy;
      float force = (1. - smoothstep(.0,.112,length(delta))) * mouse.z;
      p += (delta / max(length(delta),.001) + .36*dir)*force*(.003+.043*r*r);
      p += scatter * (dir * (.13 + .6*r) + vec2(.12-.3*p.y, .15));
      float beam = exp(-230.*pow(abs(p.y-1.42*phase.y+.39),2.));
      float shine = .9+.1*sin(t*1.7 + angle) + .42*beam + force*.65;
      vec3 violet = vec3(.47,.19,.96);
      color = mix(violet,vec3(.92,.83,1.),smoothstep(.32,1.05,l));
      color *= (.047+.94*pow(l,.81)) * shine * (.32+.68*inPlace) * (1.-.75*phase.z);
      vec2 edge = min(p,1.-p);
      color *= smoothstep(0.,.018+.12*(1.-inPlace),min(edge.x,edge.y));
      gl_Position = vec4(p.x*2.-1.,1.-p.y*2.,0.,1.);
      gl_PointSize = max(1.,phase.w*(.93 + 1.04*r + .42*l + dust*.5 + force));
    }`
  const fragment = `
    precision mediump float;
    varying vec3 color;
    void main() {
      float d = length(gl_PointCoord-.5);
      float a = 1.-smoothstep(.22,.5,d);
      gl_FragColor = vec4(color*a,color.b*a);
    }`

  function fallback() {
    const still = document.createElement('canvas')
    still.className = canvas.className
    still.setAttribute('role','img')
    still.setAttribute('aria-label',canvas.getAttribute('aria-label'))
    still.width = still.height = 1000
    const ctx = still.getContext('2d')
    for (let i=0; i<points.length; i+=4) {
      const l = points[i+2]
      ctx.fillStyle = 'rgba(' + (105+138*l) + ',' + (35+183*l) + ',255,' + (.1+.88*l) + ')'
      ctx.fillRect(points[i]*1000,points[i+1]*1000,2.4,2.4)
    }
    canvas.replaceWith(still)
  }

  const gl = canvas.getContext('webgl',{antialias:false,depth:false})
  if (!gl) return fallback()
  const program = gl.createProgram()
  for (const [type, source] of [[gl.VERTEX_SHADER,vertex],[gl.FRAGMENT_SHADER,fragment]]) {
    const shader = gl.createShader(type)
    gl.shaderSource(shader,source)
    gl.compileShader(shader)
    gl.attachShader(program,shader)
  }
  gl.linkProgram(program)
  if (!gl.getProgramParameter(program,gl.LINK_STATUS)) return fallback()
  gl.useProgram(program)
  gl.bindBuffer(gl.ARRAY_BUFFER,gl.createBuffer())
  gl.bufferData(gl.ARRAY_BUFFER,points,gl.STATIC_DRAW)
  const grain = gl.getAttribLocation(program,'grain')
  gl.enableVertexAttribArray(grain)
  gl.vertexAttribPointer(grain,4,gl.FLOAT,false,0,0)
  gl.enable(gl.BLEND)
  gl.blendFunc(gl.ONE,gl.ONE)
  const silk = window.createSilk?.(document.querySelector('.silk'))
  const phase = gl.getUniformLocation(program,'phase')
  const mouse = gl.getUniformLocation(program,'mouse')
  let x=.5,y=.5,force=0,tx=.5,ty=.5,active=0
  let frame=0,start,visible=false,scroll=0
  function draw(now) {
    frame=0
    if (!visible || document.hidden) return
    start ??= now
    const elapsed = (now-start)/1000
    const reduced = motion.matches
    const intro = reduced || seen ? 1 : Math.min(1,elapsed/1.65)
    if (intro===1 && !seen) {
      seen=true
      try { sessionStorage.setItem(key,'1') } catch {}
    }
    x += (tx-x)*.12
    y += (ty-y)*.12
    force += (active-force)*.12
    silk?.(reduced ? 0 : elapsed, intro, reduced ? 0 : scroll)
    gl.clear(gl.COLOR_BUFFER_BIT)
    gl.uniform4f(phase,reduced?0:elapsed,intro,reduced?0:scroll,canvas.width/620)
    gl.uniform3f(mouse,reduced ? .5:x,reduced ? .5:y,reduced?0:force)
    gl.drawArrays(gl.POINTS,0,points.length/4)
    if (!reduced) frame=requestAnimationFrame(draw)
  }
  function refresh() {
    if (!frame) frame=requestAnimationFrame(draw)
  }
  function trackScroll() {
    const rect = canvas.getBoundingClientRect()
    scroll = Math.min(1,Math.max(0,-rect.top/rect.width)) ** 1.6
  }
  new ResizeObserver(() => {
    canvas.width=canvas.height=Math.min(1500,Math.round(canvas.clientWidth*2))
    gl.viewport(0,0,canvas.width,canvas.height)
    trackScroll()
    refresh()
  }).observe(canvas)
  const observer = new IntersectionObserver(([entry]) => {
    visible=entry.isIntersecting
    refresh()
  })
  observer.observe(canvas)
  function leave() { tx=ty=.5; active=0 }
  function move(e) {
    const rect=canvas.getBoundingClientRect()
    tx=Math.min(1,Math.max(0,(e.clientX-rect.left)/rect.width))
    ty=Math.min(1,Math.max(0,(e.clientY-rect.top)/rect.height))
    active=tx>0 && tx<1 && ty>0 && ty<1 ? 1 : 0
  }
  window.addEventListener('pointermove',move)
  canvas.addEventListener('pointerdown',move)
  window.addEventListener('pointerup',e=>{ if(e.pointerType!=='mouse') leave() })
  window.addEventListener('pointercancel',leave)
  document.addEventListener('pointerleave',leave)
  window.addEventListener('scroll',trackScroll,{passive:true})
  document.addEventListener('visibilitychange',refresh)
  motion.addEventListener('change',refresh)
  canvas.addEventListener('webglcontextlost',()=>{
    document.querySelector('.silk').hidden=true
    visible=false
    observer.disconnect()
    fallback()
  })
})()


