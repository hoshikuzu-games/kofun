// 正面の写真の半径は 1/1.44。地金・覆輪・石を別々に成形してから材質ごとに結合する。
import {
  InstancedMesh, Object3D, Scene, PerspectiveCamera, Group, Mesh, MeshStandardMaterial, MeshPhysicalMaterial,
  Shape, Path, ExtrudeGeometry, TorusGeometry, SphereGeometry, IcosahedronGeometry,
  DirectionalLight, HemisphereLight, Color, Vector3, MathUtils
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const TAU = 2 * Math.PI;
const styles = {
  gold: [0xffc04e, 0xf6a82d], kofun: [0xebb964, 0x128354],
  sakura: [0xffb598, 0xff86ac], ocean: [0xc8e4ff, 0x007ac2],
  aurora: [0xc6bafa, 0x7657dc], flame: [0xff9941, 0xd73910],
  neon: [0x88d9ff, 0x4f37d4], jade: [0xf7bc54, 0x008665],
  luna: [0xeac176, 0x4934ae], maplefall: [0xf2ab52, 0xb52a10],
};
export const jewelKind = span => Object.keys(styles).find(k => span.classList.contains('deco-' + k));

function charm(kind) {
  const s = new Shape();
  if (kind === 'jade') {
    s.moveTo(.15,.08);
    s.bezierCurveTo(.06,-.025,.032,.13,-.07,.085);
    s.bezierCurveTo(-.24,.004,-.015,-.232,.15,.08);
    const hole = new Path();
    hole.absarc(-.062,.008,.035,0,TAU,true);
    s.holes.push(hole);
  } else if (kind === 'luna') {
    s.moveTo(.012,.142);
    s.bezierCurveTo(-.21,.127,-.15,-.216,.114,-.072);
    s.bezierCurveTo(-.02,-.084,-.075,.057,.012,.142);
  } else if (kind === 'maplefall') {
    const pts = [[0,.15],[.035,.048],[.094,.094],[.085,.01],[.14,.005],[.073,-.037],[.096,-.08],[.005,-.061],[0,-.126],[-.005,-.061],[-.096,-.08],[-.073,-.037],[-.14,.005],[-.085,.01],[-.094,.094]];
    pts.forEach(([x,y],i) => i ? s.lineTo(x,y) : s.moveTo(x,y));
  } else {
    for (let i=0; i<8; i++) {
      const a=i*TAU/8, r=i%2 ? .035 : .105;
      if (i) s.lineTo(r*Math.cos(a),r*Math.sin(a)); else s.moveTo(r,0);
    }
  }
  s.closePath();
  const bevel = kind === 'jade' ? .014 : .006;
  const geo = new ExtrudeGeometry(s,{depth:.038,bevelThickness:.018,bevelSize:bevel,bevelSegments:5,curveSegments:20});
  // 正面は磨いたカボションのように、中心から外周へ法線を寝かせる。
  const { position, normal } = geo.attributes;
  const n = new Vector3();
  for (let i=0; i<position.count; i++) {
    n.fromBufferAttribute(normal,i);
    if (n.z < .1) continue;
    n.x += position.getX(i)*n.z*4.6;
    n.y += position.getY(i)*n.z*4.6;
    n.normalize();
    normal.setXYZ(i,n.x,n.y,n.z);
  }
  return geo;
}

export function jewelry(kind, env, closeUp) {
  const [gold, tint] = styles[kind];
  const scene = new Scene(), root = new Group();
  scene.environment=env;
  scene.environmentIntensity=.78;
  scene.add(root);
  const cam = new PerspectiveCamera(18,1,.1,15);
  cam.position.z=1/Math.tan(Math.PI/20);
  const metal = new MeshStandardMaterial({color:gold,metalness:.83,roughness:.235,emissive:gold,emissiveIntensity:.12});
  const recess = new MeshStandardMaterial({color:new Color(gold).multiplyScalar(.29),metalness:.9,roughness:.37});
  const enamel = new MeshPhysicalMaterial({color:tint,metalness:.22,roughness:.23,clearcoat:1,clearcoatRoughness:.095});
  const stone = new MeshPhysicalMaterial({color:tint,metalness:.28,roughness:.14,clearcoat:1,clearcoatRoughness:.065,
    emissive:new Color(tint),emissiveIntensity:.075});
  if (kind==='jade' && closeUp) {
    stone.onBeforeCompile = shader => {
      shader.vertexShader = 'varying vec3 jadePos;\n' + shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\njadePos=position;');
      shader.fragmentShader = 'varying vec3 jadePos;\n' + shader.fragmentShader.replace('#include <color_fragment>', `
        #include <color_fragment>
        vec3 p=jadePos*72.;
        float vein=sin(p.y+p.x*.7+sin(p.x*.6+p.z)+.18*sin(p.x*3.-p.y));
        diffuseColor.rgb=mix(diffuseColor.rgb* (.83+.16*vein),vec3(.24,.71,.46),.17*smoothstep(.79,1.,vein));`);
    };
  }
  if (['aurora','neon'].includes(kind)) {
    stone.iridescence=1; stone.iridescenceIOR=1.62;
    enamel.iridescence=.9; stone.emissiveIntensity=.38;
  }
  const pearl = new MeshPhysicalMaterial({color:0xfff3d5,metalness:.26,roughness:.28,clearcoat:1});
  const batches = new Map();
  function put(geo, mat, x=0,y=0,z=0,rz=0) {
    const g = geo.index ? geo.toNonIndexed() : geo;
    g.rotateZ(rz).translate(x,y,z);
    if (!batches.has(mat)) batches.set(mat,[]);
    batches.get(mat).push(g);
  }
  const hoop = (radius,width,z,mat) => put(new TorusGeometry(radius,width,16,closeUp?160:80),mat,0,0,z);
  const bead = (x,y,z,r,mat,facets=false) => {
    const geo = facets ? new IcosahedronGeometry(r,0) : new SphereGeometry(r,closeUp?20:10,closeUp?14:7);
    put(geo.scale(1,1,.85),mat,x,y,z);
  };
  const seat = (a,r,mat,facets=false) => {
    const x=.749*Math.cos(a), y=.749*Math.sin(a);
    put(new TorusGeometry(r,.011,8,24),metal,x,y,.078);
    bead(x,y,.082,r,mat,facets);
  };
  // 凹んだ溝に七宝をはめ、細い光沢のある縁で挟む。
  hoop(.748,.06,-.013,recess);
  hoop(.749,.047,.021,kind==='gold'?metal:enamel);
  hoop(.696,.012,.028,metal);
  hoop(.8,.015,.027,metal);
  for (let n=0;n<48;n++) {
    const a=TAU*n/48;
    bead(.798*Math.cos(a),.798*Math.sin(a),.048,.012,metal);
  }
  for (let n=0;n<12;n++) {
    const a=TAU*n/12;
    if (kind==='jade' && n===9 || kind==='luna' && n===5 || kind==='maplefall' && (n===4 || n===11)) continue;
    const gem=n%3===0;
    if (kind==='sakura' && gem) {
      for (let j=0;j<5;j++) bead(.75*Math.cos(a)+.063*Math.cos(TAU*j/5),.75*Math.sin(a)+.063*Math.sin(TAU*j/5),.08,.042,stone);
      seat(a,.033,metal);
    } else if (kind==='luna' && gem) {
      put(charm('star'),metal,.76*Math.cos(a),.76*Math.sin(a),.075);
      bead(.76*Math.cos(a),.76*Math.sin(a),.13,.028,pearl);
    } else {
      const r=gem ? .075:kind==='jade' ? .055:.032;
      seat(a,r,!gem && kind!=='jade'?pearl:stone,gem && !['jade','ocean','kofun'].includes(kind));
    }
  }
  if (kind==='jade') {
    put(charm(kind),stone,0,-.79,.098,-.25);
    put(new TorusGeometry(.027,.007,8,28),metal,-.058,-.767,.15);
  }
  if (kind==='luna') put(charm(kind),metal,-.65,.413,.097,-.1);
  if (kind==='maplefall') {
    for (const sign of [-1,1]) {
      const x=.6*sign,y=-.486*sign,a=-.63*sign;
      put(charm(kind).scale(1.1,1.1,1),metal,x,y,.082,a);
      put(charm(kind).scale(.94,.94,1),stone,x,y,.11,a);
      bead(x,y,.17,.025,metal);
    }
  }
  for (const [material,pieces] of batches) {
    const mesh=new Mesh(mergeGeometries(pieces),material);
    mesh.castShadow=mesh.receiveShadow=closeUp;
    root.add(mesh);
  }
  const key=new DirectionalLight(0xffefd7,3.6), rim=new DirectionalLight(0xc9e7ff,2.1);
  key.position.set(-2,3,4); rim.position.set(2,-1,1);
  if (closeUp) {
    key.castShadow=true;
    key.shadow.mapSize.set(512,512);
    Object.assign(key.shadow.camera,{left:-1.1,right:1.1,top:1.1,bottom:-1.1,near:1,far:9});
    key.shadow.camera.updateProjectionMatrix();
    key.shadow.normalBias=.003;
    key.shadow.radius=2;
  }
  scene.add(key,rim,new HemisphereLight(0xfffaff,0x65351c,.38));
  const aim=new Vector3();
  return {scene,cam,tick(t,dt,x=0,y=0,still=false) {
    const wave=still?0:1;
    const amp=closeUp ? .38:.12;
    aim.set(MathUtils.damp(aim.x,x*amp,9,dt),MathUtils.damp(aim.y,y*amp,9,dt),0);
    root.rotation.set(aim.y+wave*.058*Math.sin(t*.79),aim.x+wave*.085*Math.sin(t*.61),wave*.022*Math.sin(t*.48));
    scene.environmentRotation.y=aim.x+wave*.69*Math.sin(t*.58);
    scene.environmentRotation.x=aim.y+wave*.18*Math.cos(t*.8);
    key.position.x=-2+wave*1.6*Math.sin(t*.86)+aim.x*4;
    rim.position.y=-1+wave*1.4*Math.sin(t*.68);
  }};
}

// 奥行きの違う軌道を一度の描画で重ねる。既存のヘッダー画像はそのまま残す。
export function atmosphereJewels(kind, env, aspect) {
  const scene = new Scene(), cam = new PerspectiveCamera(42,aspect,.1,20);
  scene.environment=env;
  cam.position.z=5;
  const isLeaf=kind==='maplefall', isStar=kind==='luna';
  const geometry=isLeaf ? charm(kind) : isStar ? charm('star') : new SphereGeometry(.07,12,8);
  const material=new MeshStandardMaterial({
    color:isLeaf ? 0xf67425 : isStar ? 0xffe5ac : 0x5bffce,
    emissive:isLeaf ? 0x651402 : isStar ? 0xffcb6a : 0x1dcb84,
    emissiveIntensity:isLeaf ? .35 : .72,metalness:.48,roughness:.2,
  });
  const count=isLeaf ? 14 : 24;
  const mesh=new InstancedMesh(geometry,material,count), pose=new Object3D();
  mesh.frustumCulled=false;
  const light=new DirectionalLight(0xfff3d8,3);
  light.position.set(-3,4,4);
  scene.add(mesh,light);
  const particles=Array.from({length:count},(_,i)=>({
    x:((i*.618)%1-.5)*3.86*aspect,y:(i*.367)%1,z:Math.sin(i*7)*1.65,
    speed:.035+.041*((i*.61)%1),phase:i*4.72,
  }));
  return {scene,cam,tick(t) {
    particles.forEach(({x,y,z,speed,phase},i)=>{
      const u=t*speed+phase;
      const h=isLeaf ? 2.35-4.7*((y+t*speed)%1) : (y-.5)*3.8+.21*Math.cos(u*5);
      pose.position.set((x+.37*Math.sin(u*4))*(1-z/5),h*(1-z/5),z);
      pose.rotation.set(.55*Math.cos(u*8),isLeaf ? u*9 : .46*Math.cos(u*7),u*4);
      pose.scale.setScalar(isLeaf ? 1.5 : .82+.33*Math.sin(u*17));
      pose.updateMatrix();
      mesh.setMatrixAt(i,pose.matrix);
    });
    mesh.instanceMatrix.needsUpdate=true;
  }};
}
