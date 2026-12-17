// One animation clock drives the search border and its fainter suggestion border.
const PAD = 16;
const QUARTER = Math.PI / 2;
const tau = Math.PI * 2;

export function perimeter(w: number, h: number, radius: number) {
  const r = Math.max(0, Math.min(radius, w / 2, h / 2));
  const a = w - 2*r, b = h - 2*r, c = QUARTER*r;
  const length = 2*(a + b) + 4*c;
  function arc(x: number, y: number, angle: number, extra: number) {
    return [x + (r + extra)*Math.cos(angle), y + (r + extra)*Math.sin(angle)];
  }
  // Start on the upper right. Increasing distance goes left across the top,
  // down the left edge, right along the bottom, then up the right edge.
  function point(distance: number, extra = 0) {
    let d = ((distance % length) + length) % length;
    if (d < a) return [w-r-d, -extra];
    d -= a;
    if (d < c) return arc(r, r, -QUARTER - d/r, extra);
    d -= c;
    if (d < b) return [-extra, r+d];
    d -= b;
    if (d < c) return arc(r, h-r, Math.PI - d/r, extra);
    d -= c;
    if (d < a) return [r+d, h+extra];
    d -= a;
    if (d < c) return arc(w-r, h-r, QUARTER - d/r, extra);
    d -= c;
    if (d < b) return [w+extra, h-r-d];
    d -= b;
    return arc(w-r, r, -d/r, extra);
  }
  return {length, point};
}

function makeTrack(form: HTMLFormElement, target: HTMLElement, faint: boolean) {
  const layer = document.createElement('canvas');
  layer.className = faint ? 'search-shimmer results-shimmer' : 'search-shimmer';
  layer.setAttribute('aria-hidden', 'true');
  form.append(layer);
  const g = layer.getContext('2d')!;
  let edge = perimeter(1,1,0);
  let width = 1, height = 1, ratio = 1, radius = 0;
  let color = 'rgb(50,135,255)';
  function measure() {
    const box = target.getBoundingClientRect();
    width = Math.max(1,box.width-1);
    height = Math.max(1,box.height-1);
    ratio = Math.min(window.devicePixelRatio || 1, 2);
    radius = Math.max(0, parseFloat(getComputedStyle(target).borderTopLeftRadius)-.5);
    edge = perimeter(width,height,radius);
    const w = width + PAD*2, h = height + PAD*2;
    layer.style.width = w+'px';
    layer.style.height = h+'px';
    if (layer.width!==Math.ceil(w*ratio)) layer.width = Math.ceil(w*ratio);
    if (layer.height!==Math.ceil(h*ratio)) layer.height = Math.ceil(h*ratio);
    g.setTransform(ratio,0,0,ratio,PAD*ratio,PAD*ratio);
  }
  new ResizeObserver(measure).observe(target, {box:'border-box'});
  new MutationObserver(measure).observe(target, {attributes:true, attributeFilter:['style']});
  measure();

  function stroke(start: number, end: number, thickness: number, alpha: number, ink: string) {
    g.lineWidth = thickness;
    g.strokeStyle = ink;
    g.globalAlpha = alpha;
    g.beginPath();
    const n = Math.ceil((end-start)/2);
    for (let i=0; i<=n; i++) {
      const [x,y] = edge.point(start + (end-start)*i/n);
      if (i) g.lineTo(x,y); else g.moveTo(x,y);
    }
    g.stroke();
  }
  function glint(d: number, offset: number, size: number, opacity: number, star: boolean) {
    const [x,y] = edge.point(d,offset);
    g.globalAlpha = opacity;
    g.fillStyle = star ? '#ffffff' : color;
    g.beginPath();
    if (star) {
      g.moveTo(x-size,y);
      g.quadraticCurveTo(x,y,x,y-size*1.18);
      g.quadraticCurveTo(x,y,x+size,y);
      g.quadraticCurveTo(x,y,x,y+size*1.18);
      g.quadraticCurveTo(x,y,x-size,y);
    } else {
      g.arc(x,y,size,0,tau);
    }
    g.fill();
  }
  function clear() {
    g.clearRect(-PAD,-PAD,width+PAD*2+1,height+PAD*2+1);
  }
  function draw(phase:number, elapsed:number, rgb:string, strength:number) {
    color = rgb;
    const head = phase*edge.length;
    const extent = Math.min(faint ? 180 : 265,edge.length*.21);
    const gain = Math.min(1,elapsed/220) * strength * (faint ? .20 : 1);
    clear();
    g.lineCap = 'round';
    g.lineJoin = 'round';
    // Several narrow, translucent strokes keep the bloom local to the edge.
    for (let i=0; i<12; i++) {
      const k = i/12;
      const start = head - (1-k)*extent;
      const end = start + extent/12;
      const opacity = gain * (.04 + .96*k*k);
      if (!faint) stroke(start,end,12,opacity*.055,color);
      stroke(start,end,5,opacity*.15,color);
      stroke(start,end,1.55,opacity,color);
    }
    stroke(head-45, head+1, 1.4, gain*.95, color);
    stroke(head-17, head, .95, gain*.85, faint ? color : '#f6fbff');
    const [x,y] = edge.point(head-2);
    const halo = g.createRadialGradient(x,y,0,x,y,14);
    halo.addColorStop(0,color);
    halo.addColorStop(1,color.replace('rgb(', 'rgba(').replace(')', ',0)'));
    g.globalAlpha = gain*.59;
    g.fillStyle = halo;
    g.fillRect(x-14,y-14,28,28);
    glint(head-2,0,(faint ? 2.6 : 3.6)+.6*Math.sin(elapsed*.006),Math.min(1,gain*1.3),true);
    // Points stay near the spot they were shed as the highlight moves on.
    const step = edge.length/Math.ceil(edge.length/8);
    for (let i=0; i<32; i++) {
      const spot = (Math.floor(head/step)-i)*step;
      const d = (head-spot)/extent;
      if (d>1) break;
      const seed = ((spot/step+edge.length/step) % (edge.length/step));
      const noise = Math.sin(seed*43.135);
      const flicker = .5+.5*Math.sin(seed*4.61 + elapsed*.009);
      const bright = Math.abs(noise)>.88;
      glint(spot, (faint ? 2.5 : 2.8+4*d)*noise, bright ? 1.35+flicker*1.85 : .55+flicker*.78,
        Math.min(1,gain*(1-d*d)*(.15+flicker*.98)),bright);
    }
  }
  return {draw,clear};
}

export function mountShimmer(form: HTMLFormElement) {
  const list = form.querySelector<HTMLElement>('.composer-suggestions')!;
  const search = makeTrack(form,form,false);
  const results = makeTrack(form,list,true);
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  let color = 'rgb(50,135,255)', seconds = 4.6, strength = 0.65;
  let frame = 0, previous = 0, elapsed = 0, phase = .08, running = false;
  let enabled = true, suggestions = true, showingResults = false;
  function paint(now: number) {
    frame = 0;
    if (!running) return;
    const dt = previous ? Math.min(80, now-previous) : 0;
    previous = now;
    elapsed += dt;
    phase = (phase + dt/(1000*seconds)) % 1;
    search.draw(phase,elapsed,color,strength);
    if (showingResults) results.draw((phase+.96)%1,elapsed,color,strength);
    frame = requestAnimationFrame(paint);
  }
  function refresh() {
    const active = document.body.classList.contains('focus-mode') && enabled;
    form.classList.toggle('shimmer-on', active);
    const next = active && !document.hidden && !reduced.matches;
    const visible = next && suggestions && list.classList.contains('open');
    if (showingResults && !visible) results.clear();
    showingResults = visible;
    if (next === running) return;
    running = next;
    if (running) {
      previous = elapsed = 0;
      phase = .08;
      frame = requestAnimationFrame(paint);
    } else {
      cancelAnimationFrame(frame);
      search.clear();
    }
  }
  // The page can autofocus on load. Only the real search focus mode lights up.
  new MutationObserver(refresh).observe(document.body, {attributes:true, attributeFilter:['class']});
  new MutationObserver(refresh).observe(list, {attributes:true, attributeFilter:['class']});
  reduced.addEventListener('change', refresh);
  document.addEventListener('visibilitychange',refresh);
  return (on: boolean, rgb: string, intensity: number, duration: number, onSuggestions: boolean) => {
    enabled = on;
    suggestions = onSuggestions;
    color = rgb;
    strength = intensity;
    seconds = duration;
    refresh();
  };
}
