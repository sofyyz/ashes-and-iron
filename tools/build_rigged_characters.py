#!/usr/bin/env python3
"""Build skinned glTF 2.0 character assets for Ashes and Iron.

The exported models are real skinned meshes (glTF skin + JOINTS_0/WEIGHTS_0),
not Babylon primitive mannequins. Their anatomy is generated as a continuous
implicit body surface, with independent weighted armor and cloth meshes.
"""
from __future__ import annotations
import json, math, struct, os, random
from pathlib import Path
import numpy as np
from PIL import Image, ImageDraw, ImageFilter
from scipy.ndimage import gaussian_filter
from skimage.measure import marching_cubes

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / 'public/assets/characters'
MAT = ROOT / 'public/assets/materials'
CHARMAT = MAT / 'character'
OUT.mkdir(parents=True, exist_ok=True)
CHARMAT.mkdir(parents=True, exist_ok=True)
BODY_CACHE = {}

# ---------- Procedural PBR surface maps used by the authored 3D meshes ----------
def make_surface_maps():
    rng = np.random.default_rng(20261229)
    n = 1024
    yy, xx = np.mgrid[0:n, 0:n]
    broad = gaussian_filter(rng.normal(0, 1, (n, n)), 32)
    fine = gaussian_filter(rng.normal(0, 1, (n, n)), 2)
    pores = rng.normal(0, 1, (n, n))
    def write_set(name, rgb, rough, metallic, detail_weight=0.16):
        noise = broad * 18 + fine * 7 + pores * 2
        arr = np.stack([np.clip(rgb[i] + noise, 0, 255) for i in range(3)], axis=-1).astype(np.uint8)
        im = Image.fromarray(arr, 'RGB')
        im.save(CHARMAT / f'{name}_basecolor.webp', 'WEBP', quality=95, method=4)
        height = np.clip(128 + broad * 18 + fine * 14 + pores * 4, 0, 255).astype(np.uint8)
        h = Image.fromarray(height, 'L')
        h_np = np.asarray(h, dtype=np.float32) / 255.0
        gy, gx = np.gradient(h_np)
        nx = -gx * 5.5; ny = -gy * 5.5; nz = np.ones_like(nx)
        norm = np.sqrt(nx*nx + ny*ny + nz*nz)
        normal = np.stack([(nx/norm*0.5+0.5)*255, (ny/norm*0.5+0.5)*255, (nz/norm*0.5+0.5)*255], axis=-1).astype(np.uint8)
        Image.fromarray(normal, 'RGB').save(CHARMAT / f'{name}_normal.webp', 'WEBP', quality=98, method=4)
        orm = np.zeros((n,n,3), dtype=np.uint8)
        orm[:,:,0] = 220 # AO
        orm[:,:,1] = int(rough * 255)
        orm[:,:,2] = int(metallic * 255)
        Image.fromarray(orm, 'RGB').save(CHARMAT / f'{name}_orm.webp', 'WEBP', quality=96, method=4)
    write_set('skin', (132, 88, 68), .82, 0.0)
    write_set('undead_skin', (89, 94, 81), .9, 0.0)
    write_set('oxblood_cloth', (60, 19, 22), .94, 0.0)
    write_set('charcoal_cloth', (31, 31, 33), .92, 0.0)
    write_set('dark_leather', (54, 34, 22), .78, 0.0)
    write_set('chainmail', (77, 79, 77), .56, .72)
    # Use the generated AI fabric swatch as the actual material albedo, then derive
    # tangent-space normals and roughness maps from its fiber relief.
    ai_cloth = ROOT / 'art_source/oxblood-cloth-ai.png'
    if ai_cloth.exists():
        cloth = Image.open(ai_cloth).convert('RGB').resize((n,n), Image.Resampling.LANCZOS)
        cloth.save(CHARMAT / 'oxblood_cloth_basecolor.webp', 'WEBP', quality=95, method=4)
        gray = np.asarray(cloth.convert('L'), dtype=np.float32) / 255.0
        gy, gx = np.gradient(gaussian_filter(gray, 0.8))
        nx, ny, nz = -gx*7.0, -gy*7.0, np.ones_like(gx)
        norm = np.sqrt(nx*nx+ny*ny+nz*nz)
        normal = np.stack([(nx/norm*.5+.5)*255,(ny/norm*.5+.5)*255,(nz/norm*.5+.5)*255],axis=-1).astype(np.uint8)
        Image.fromarray(normal,'RGB').save(CHARMAT / 'oxblood_cloth_normal.webp', 'WEBP', quality=98, method=4)
    # Interlocking ring pattern for real chainmail material response.
    mail = Image.new('RGB',(n,n),(54,57,57)); draw=ImageDraw.Draw(mail)
    spacing=22; radius=11
    for row in range(-1,n//spacing+2):
        for col in range(-1,n//spacing+2):
            cx=col*spacing+(row%2)*(spacing//2); cy=row*spacing
            base=105+int(18*np.sin(col*1.7+row*.8))
            draw.ellipse((cx-radius,cy-radius,cx+radius,cy+radius),outline=(base,base+2,base+4),width=5)
            draw.arc((cx-radius+3,cy-radius+3,cx+radius-3,cy+radius-3),25,210,fill=(base+30,base+31,base+32),width=2)
    mail.save(CHARMAT / 'chainmail_basecolor.png', optimize=True)
    mgray=np.asarray(mail.convert('L'),dtype=np.float32)/255.0
    gy,gx=np.gradient(gaussian_filter(mgray,.55)); nx,ny,nz=-gx*6,-gy*6,np.ones_like(gx); norm=np.sqrt(nx*nx+ny*ny+nz*nz)
    nrm=np.stack([(nx/norm*.5+.5)*255,(ny/norm*.5+.5)*255,(nz/norm*.5+.5)*255],axis=-1).astype(np.uint8)
    Image.fromarray(nrm,'RGB').save(CHARMAT / 'chainmail_normal.webp', 'WEBP', quality=98, method=4)

make_surface_maps()

# ---------- Small glTF builder ----------
class GLB:
    def __init__(self):
        self.bin = bytearray()
        self.bufferViews=[]; self.accessors=[]; self.images=[]; self.textures=[]; self.samplers=[]; self.materials=[]; self.meshes=[]; self.nodes=[]; self.skins=[]; self.animations=[]
        self._texture_cache={}; self._material_cache={}
    def add_blob(self, data: bytes, target=None, stride=None):
        while len(self.bin)%4: self.bin.append(0)
        off=len(self.bin); self.bin.extend(data)
        view={'buffer':0,'byteOffset':off,'byteLength':len(data)}
        if target is not None: view['target']=target
        if stride is not None: view['byteStride']=stride
        self.bufferViews.append(view)
        return len(self.bufferViews)-1
    def accessor(self, arr, typ, component=5126, target=34962, normalized=False, minmax=False):
        a=np.asarray(arr)
        if component==5126: a=a.astype('<f4', copy=False)
        elif component==5123: a=a.astype('<u2', copy=False)
        elif component==5125: a=a.astype('<u4', copy=False)
        elif component==5121: a=a.astype('u1', copy=False)
        raw=np.ascontiguousarray(a).tobytes()
        view=self.add_blob(raw,target)
        count=a.shape[0]
        acc={'bufferView':view,'componentType':component,'count':int(count),'type':typ}
        if normalized: acc['normalized']=True
        if minmax and typ=='VEC3':
            acc['min']=a.min(axis=0).astype(float).tolist(); acc['max']=a.max(axis=0).astype(float).tolist()
        self.accessors.append(acc); return len(self.accessors)-1
    def image_texture(self, relative_uri):
        if relative_uri in self._texture_cache: return self._texture_cache[relative_uri]
        self.images.append({'uri':relative_uri}); image_idx=len(self.images)-1
        if not self.samplers: self.samplers.append({'magFilter':9729,'minFilter':9987,'wrapS':10497,'wrapT':10497})
        self.textures.append({'sampler':0,'source':image_idx}); idx=len(self.textures)-1
        self._texture_cache[relative_uri]=idx; return idx
    def material(self, name, base_uri, normal_uri, orm_uri, color=(1,1,1,1), metallic=0.0, roughness=0.8, double=False, emissive=None):
        key=(name,base_uri,normal_uri,orm_uri,tuple(color),metallic,roughness,double,tuple(emissive or []))
        if key in self._material_cache: return self._material_cache[key]
        pbr={'baseColorFactor':list(color),'metallicFactor':metallic,'roughnessFactor':roughness}
        if base_uri: pbr['baseColorTexture']={'index':self.image_texture(base_uri)}
        m={'name':name,'pbrMetallicRoughness':pbr,'doubleSided':bool(double)}
        if normal_uri: m['normalTexture']={'index':self.image_texture(normal_uri),'scale':0.55 if metallic<0.5 else 0.75}
        if orm_uri: pbr['metallicRoughnessTexture']={'index':self.image_texture(orm_uri)}
        if emissive: m['emissiveFactor']=list(emissive)
        self.materials.append(m); idx=len(self.materials)-1; self._material_cache[key]=idx; return idx
    def add_mesh(self, name, primitives, node_name=None, skin=0):
        # primitives: list of dictionaries carrying geometry arrays and material index
        gltf_prims=[]
        for p in primitives:
            attrs={
                'POSITION':self.accessor(p['positions'],'VEC3',5126,34962,False,True),
                'NORMAL':self.accessor(p['normals'],'VEC3',5126,34962),
                'TEXCOORD_0':self.accessor(p['uvs'],'VEC2',5126,34962),
                'JOINTS_0':self.accessor(p['joints'],'VEC4',5123,34962),
                'WEIGHTS_0':self.accessor(p['weights'],'VEC4',5126,34962),
            }
            indices=np.asarray(p['indices'],dtype=np.uint32)
            acc=self.accessor(indices,'SCALAR',5125,34963)
            gltf_prims.append({'attributes':attrs,'indices':acc,'material':p['material'],'mode':4})
        self.meshes.append({'name':name,'primitives':gltf_prims}); mi=len(self.meshes)-1
        self.nodes.append({'name':node_name or name,'mesh':mi,'skin':skin}); return len(self.nodes)-1
    def save(self,path, scene_nodes, skin_joints, skeleton_node, inverse_bind):
        ibm_acc=self.accessor(np.asarray(inverse_bind,dtype=np.float32),'MAT4',5126,None)
        self.skins=[{'name':'AshesAndIron_Skeleton','inverseBindMatrices':ibm_acc,'joints':skin_joints,'skeleton':skeleton_node}]
        self.nodes[0:0]=[]
        doc={'asset':{'version':'2.0','generator':'Ashes and Iron Character Forge 1.0'},'scene':0,'scenes':[{'nodes':scene_nodes}],
             'nodes':self.nodes,'meshes':self.meshes,'skins':self.skins,'materials':self.materials,
             'buffers':[{'byteLength':len(self.bin)}],'bufferViews':self.bufferViews,'accessors':self.accessors}
        if self.images: doc['images']=self.images; doc['textures']=self.textures; doc['samplers']=self.samplers
        raw=json.dumps(doc,separators=(',',':')).encode('utf-8')
        while len(raw)%4: raw+=b' '
        while len(self.bin)%4: self.bin.append(0)
        total=12+8+len(raw)+8+len(self.bin)
        out=bytearray(struct.pack('<III',0x46546C67,2,total))
        out+=struct.pack('<II',len(raw),0x4E4F534A)+raw
        out+=struct.pack('<II',len(self.bin),0x004E4942)+self.bin
        Path(path).write_bytes(out)

# ---------- Geometry helpers ----------
def quat_from_y(direction):
    d=np.asarray(direction,float); d=d/(np.linalg.norm(d)+1e-9)
    y=np.array([0.,1.,0.])
    dot=float(np.dot(y,d))
    if dot < -0.99999: q=np.array([1.,0.,0.,0.])
    else:
        c=np.cross(y,d); q=np.array([c[0],c[1],c[2],1+dot]); q=q/(np.linalg.norm(q)+1e-9)
    return q # xyzw

def qrotate(q, p):
    x,y,z,w=q; v=np.asarray(p)
    qv=np.array([x,y,z]); return v+2*np.cross(qv,np.cross(qv,v)+w*v)

def ellipsoid_sdf(X,Y,Z,c,r):
    x=(X-c[0])/r[0]; y=(Y-c[1])/r[1]; z=(Z-c[2])/r[2]
    k0=np.sqrt(x*x+y*y+z*z+1e-12)
    k1=np.sqrt((x/r[0])**2+(y/r[1])**2+(z/r[2])**2+1e-12)
    return k0*(k0-1)/k1

def capsule_sdf(X,Y,Z,a,b,r):
    pa=np.stack([X-a[0],Y-a[1],Z-a[2]],axis=-1)
    ba=np.asarray(b)-np.asarray(a)
    h=np.clip(np.sum(pa*ba,axis=-1)/(np.dot(ba,ba)+1e-12),0,1)
    q=pa-h[...,None]*ba
    return np.sqrt(np.sum(q*q,axis=-1)+1e-12)-r

def smooth_min(a,b,k):
    h=np.clip(0.5+0.5*(b-a)/k,0,1)
    return b*(1-h)+a*h-k*h*(1-h)

def body_surface(style='knight'):
    cache_key = 'hollow' if style == 'hollow' else ('heavy' if style in ('warden','graveknight') else 'standard')
    if cache_key in BODY_CACHE: return BODY_CACHE[cache_key]
    # Dense anatomical implicit surface: blended pelvis, abdomen, thorax, shoulders,
    # arms, hands, thighs, shins, feet, skull, jaw, nose and ears.
    if style in ('pyro','witness','hunter'): sx=1.0; torso=0.95; limb=0.96
    elif style in ('warden','graveknight'): sx=1.0; torso=1.13; limb=1.08
    elif style=='hollow': sx=1.0; torso=0.84; limb=0.88
    else: sx=1.0; torso=1.0; limb=1.0
    nx,ny,nz=84,144,64
    xs=np.linspace(-0.62*sx,0.62*sx,nx,dtype=np.float32)
    ys=np.linspace(-0.03,2.12,ny,dtype=np.float32)
    zs=np.linspace(-0.52,0.52,nz,dtype=np.float32)
    X,Y,Z=np.meshgrid(xs,ys,zs,indexing='ij')
    d=np.full(X.shape, 10.0, dtype=np.float32)
    def add_ell(c,r,k=.035):
        nonlocal d
        d=smooth_min(d,ellipsoid_sdf(X,Y,Z,c,r).astype(np.float32),k)
    def add_cap(a,b,r,k=.028):
        nonlocal d
        d=smooth_min(d,capsule_sdf(X,Y,Z,a,b,r).astype(np.float32),k)
    # pelvis and torso volume with natural taper
    add_ell((0,.90,0),(.215*sx,.175,.14),.05)
    add_ell((0,1.08,0),(.18*sx,.22*torso,.125),.055)
    add_ell((0,1.34,-.006),(.245*sx,.285*torso,.15),.055)
    # chest muscles, trapezius, lats
    for s in [-1,1]:
        add_ell((s*.115*sx,1.37,.068),(.135*sx,.13*torso,.087),.04)
        add_ell((s*.19*sx,1.28,-.04),(.075*sx,.18,.105),.05)
        add_ell((s*.245*sx,1.47,-.005),(.125*sx,.13,.13),.04)
    add_ell((0,1.53,-.015),(.17*sx,.12,.125),.045)
    add_ell((0,1.63,0),(.073,.12,.072),.035)
    # skull, cheekbones, jaw, ears and nose
    add_ell((0,1.80,.005),(.12*sx,.165,.112),.035)
    add_ell((0,1.715,.035),(.092*sx,.085,.095),.025)
    for s in [-1,1]:
        add_ell((s*.112*sx,1.80,0),(.03,.055,.035),.014)
        add_ell((s*.048*sx,1.79,.094),(.032,.021,.026),.012)
    add_ell((0,1.775,.13),(.021,.05,.032),.012)
    # arms with deltoids, biceps/triceps, forearms and hands
    for s in [-1,1]:
        shoulder=(s*.285*sx,1.43,-.005); elbow=(s*.345*sx,1.13,.018); wrist=(s*.36*sx,.89,.045)
        add_cap(shoulder,elbow,.081*limb,.035)
        add_ell((s*.335*sx,1.29,.04),(.067,.12,.077),.03)
        add_cap(elbow,wrist,.055*limb,.026)
        add_ell((s*.36*sx,.82,.065),(.065,.085,.047),.02)
        # fingers spread forward/down, blended at palm
        for j in range(4):
            ox=(j-1.5)*.022
            a=(s*.36*sx+ox,.79,.095); b=(s*.36*sx+ox*1.25,.72-(abs(j-1.5)*.008),.13)
            add_cap(a,b,.012,.008)
        add_cap((s*.325*sx,.835,.055),(s*.29*sx,.79,.115),.018,.008) # thumb
    # thighs and calves (slight natural bow), ankle and feet
    for s in [-1,1]:
        hip=(s*.125*sx,.88,0); knee=(s*.135*sx,.48,.015); ankle=(s*.135*sx,.13,-.005)
        add_cap(hip,knee,.105*limb,.045)
        add_ell((s*.125*sx,.73,.012),(.10*limb,.15,.105),.035)
        add_cap(knee,ankle,.071*limb,.03)
        add_ell((s*.135*sx,.105,.075),(.082*limb,.07,.16),.025)
        add_ell((s*.135*sx,.16,-.01),(.074,.08,.08),.025)
    vol=np.asarray(d)
    verts, faces, normals, vals = marching_cubes(vol, level=0.0, spacing=(xs[1]-xs[0],ys[1]-ys[0],zs[1]-zs[0]), allow_degenerate=False)
    verts += np.array([xs[0],ys[0],zs[0]])
    # marching_cubes normals point outward for sdf<0 interior; ensure consistent handedness
    faces=faces.astype(np.int32)
    # cylindrical UV projection, slightly relax poles
    u=np.arctan2(verts[:,2],verts[:,0])/(2*np.pi)+.5
    v=verts[:,1]/2.12
    uv=np.stack([u,v],axis=1).astype(np.float32)
    result=(verts.astype(np.float32), faces, normals.astype(np.float32), uv)
    BODY_CACHE[cache_key]=result
    return result

def make_uv_sphere(center, scale, seg=28, rings=16):
    c=np.array(center,float); sc=np.array(scale,float)
    pos=[]; nor=[]; uv=[]; faces=[]
    for j in range(rings+1):
        v=j/rings; phi=np.pi*v
        for i in range(seg+1):
            u=i/seg; th=2*np.pi*u
            n=np.array([np.sin(phi)*np.cos(th),np.cos(phi),np.sin(phi)*np.sin(th)])
            pos.append(c+n*sc); nn=n/sc; nn=nn/(np.linalg.norm(nn)+1e-9); nor.append(nn); uv.append([u,1-v])
    for j in range(rings):
        for i in range(seg):
            a=j*(seg+1)+i; b=a+1; d=(j+1)*(seg+1)+i; cc=d+1
            faces.extend([[a,d,b],[b,d,cc]])
    return np.asarray(pos,np.float32),np.asarray(faces,np.int32),np.asarray(nor,np.float32),np.asarray(uv,np.float32)

def append_geom(target, geom):
    p,f,n,uv=geom; off=len(target['positions'])
    target['positions'].extend(p.tolist()); target['normals'].extend(n.tolist()); target['uvs'].extend(uv.tolist()); target['indices'].extend((f+off).reshape(-1).tolist())

def new_geom(): return {'positions':[],'normals':[],'uvs':[],'indices':[]}

def sphere_geom(center, scale, seg=28, rings=16):
    return make_uv_sphere(center,scale,seg,rings)

def orient_pts(points, center, q):
    return np.asarray([qrotate(q,p)+np.asarray(center) for p in points])

def make_tube(a,b,rx,rz, seg=24, rings=8, material_transform=None):
    a=np.asarray(a,float); b=np.asarray(b,float); d=b-a; d=d/(np.linalg.norm(d)+1e-9); q=quat_from_y(d)
    pos=[]; nor=[]; uv=[]; faces=[]
    for j in range(rings+1):
        t=j/rings; rad=1.0+0.07*np.sin(np.pi*t)
        c=a*(1-t)+b*t
        for i in range(seg+1):
            u=i/seg; th=u*2*np.pi
            local=np.array([np.cos(th)*rx*rad, (t-.5)*np.linalg.norm(b-a), np.sin(th)*rz*rad])
            nn=np.array([np.cos(th)/max(rx,1e-4),0,np.sin(th)/max(rz,1e-4)])
            pos.append(qrotate(q,local)+((a+b)*.5)); nn=qrotate(q,nn); nn/=np.linalg.norm(nn)+1e-9; nor.append(nn); uv.append([u,t])
    for j in range(rings):
        for i in range(seg):
            x=j*(seg+1)+i; y=x+1; z=x+seg+1; w=z+1
            faces.extend([[x,y,z],[y,w,z]])
    return np.asarray(pos,np.float32),np.asarray(faces,np.int32),np.asarray(nor,np.float32),np.asarray(uv,np.float32)

def ellipsoid_patch(center, scale, side='front', u0=-1.15, u1=1.15, v0=-.72, v1=1.05, nu=32,nv=20, thickness=.015):
    # Ellipsoidal armor shell surface with an inner back shell and closed perimeter.
    c=np.asarray(center,float); sc=np.asarray(scale,float)
    pos=[]; nor=[]; uv=[]; faces=[]
    sign=1 if side=='front' else -1
    for layer in [0,1]:
        sx=1+(thickness if layer==0 else -thickness)/max(sc[0],1e-4)
        sy=1+(thickness if layer==0 else -thickness)/max(sc[1],1e-4)
        sz=1+(thickness if layer==0 else -thickness)/max(sc[2],1e-4)
        for j in range(nv+1):
            vv=v0+(v1-v0)*j/nv
            for i in range(nu+1):
                uu=u0+(u1-u0)*i/nu
                x=np.sin(uu)*np.cos(vv); y=np.sin(vv); z=sign*np.cos(uu)*np.cos(vv)
                pp=np.array([x*sc[0]*sx,y*sc[1]*sy,z*sc[2]*sz])+c
                nn=np.array([x/max(sc[0],1e-4),y/max(sc[1],1e-4),z/max(sc[2],1e-4)]); nn/=np.linalg.norm(nn)+1e-9
                pos.append(pp); nor.append(nn if layer==0 else -nn); uv.append([i/nu,j/nv])
    stride=(nu+1)*(nv+1)
    for layer in [0,1]:
        base=layer*stride
        for j in range(nv):
            for i in range(nu):
                a=base+j*(nu+1)+i;b=a+1;d=a+nu+1;cc=d+1
                if layer==0: faces.extend([[a,b,d],[b,cc,d]])
                else: faces.extend([[a,d,b],[b,d,cc]])
    # edge stitching
    for edge in [list(range(nu+1)), [j*(nu+1)+nu for j in range(nv+1)], [nv*(nu+1)+i for i in range(nu+1)], [j*(nu+1) for j in range(nv+1)]]:
        for i in range(len(edge)-1):
            a=edge[i];b=edge[i+1];d=a+stride;cc=b+stride
            faces.extend([[a,d,b],[b,d,cc]])
    return np.asarray(pos,np.float32),np.asarray(faces,np.int32),np.asarray(nor,np.float32),np.asarray(uv,np.float32)

# bone rest info: name, midpoint, axis, influence kind
BONE_DEFS = [
 ('pelvis',(0,.94,0),(0,1,0)), ('spine',(0,1.16,0),(0,1,0)), ('chest',(0,1.38,0),(0,1,0)), ('neck',(0,1.62,0),(0,1,0)), ('head',(0,1.8,0),(0,1,0)),
 ('shoulder.L',(-.30,1.29,.005),(0,-1,0)),('forearm.L',(-.352,1.01,.03),(0,-1,0)),('hand.L',(-.36,.82,.07),(0,-1,0)),
 ('shoulder.R',(.30,1.29,.005),(0,-1,0)),('forearm.R',(.352,1.01,.03),(0,-1,0)),('hand.R',(.36,.82,.07),(0,-1,0)),
 ('thigh.L',(-.13,.68,0),(0,-1,0)),('calf.L',(-.135,.30,0),(0,-1,0)),('foot.L',(-.135,.10,.08),(0,0,1)),
 ('thigh.R',(.13,.68,0),(0,-1,0)),('calf.R',(.135,.30,0),(0,-1,0)),('foot.R',(.135,.10,.08),(0,0,1)),
 ('armor.chest',(0,1.24,0),(0,1,0)),('armor.shoulder.L',(-.29,1.42,0),(0,-1,0)),('armor.shoulder.R',(.29,1.42,0),(0,-1,0)),
 ('armor.forearm.L',(-.35,1.01,.03),(0,-1,0)),('armor.forearm.R',(.35,1.01,.03),(0,-1,0)),
 ('armor.thigh.L',(-.13,.68,0),(0,-1,0)),('armor.thigh.R',(.13,.68,0),(0,-1,0)),
 ('armor.greave.L',(-.135,.30,0),(0,-1,0)),('armor.greave.R',(.135,.30,0),(0,-1,0)),('armor.helmet',(0,1.80,0),(0,1,0)),
 ('armor.gauntlet.L',(-.36,.82,.07),(0,-1,0)),('armor.gauntlet.R',(.36,.82,.07),(0,-1,0)),
 ('cape.top',(0,1.45,-.15),(0,-1,0)),('cape.mid',(0,1.05,-.22),(0,-1,0)),('cape.lower',(0,.62,-.34),(0,-1,0)),('cape.tip',(0,.22,-.42),(0,-1,0)),
 ('cloth.hood',(0,1.78,-.035),(0,1,0)),('cloth.robe',(0,.94,0),(0,-1,0)),
]
BONE_INDEX={b[0]:i for i,b in enumerate(BONE_DEFS)}

def make_joint_data(pos, explicit_bone=None, style='knight'):
    if explicit_bone:
        j=BONE_INDEX[explicit_bone]
        return np.tile(np.array([j,0,0,0],np.uint16),(len(pos),1)),np.tile(np.array([1,0,0,0],np.float32),(len(pos),1))
    # Soft skinning by distance to the closest named anatomical segment.
    segs=[
      ('pelvis',(0,.80,0),(0,1.04,0)),('spine',(0,1.02,0),(0,1.31,0)),('chest',(0,1.25,0),(0,1.53,0)),('neck',(0,1.54,0),(0,1.72,0)),('head',(0,1.68,0),(0,1.96,0)),
      ('shoulder.L',(-.27,1.45,0),(-.34,1.13,.02)),('forearm.L',(-.34,1.13,.02),(-.36,.88,.05)),('hand.L',(-.36,.82,.07),(-.36,.72,.13)),
      ('shoulder.R',(.27,1.45,0),(.34,1.13,.02)),('forearm.R',(.34,1.13,.02),(.36,.88,.05)),('hand.R',(.36,.82,.07),(.36,.72,.13)),
      ('thigh.L',(-.125,.90,0),(-.135,.48,.015)),('calf.L',(-.135,.48,.015),(-.135,.13,0)),('foot.L',(-.135,.13,0),(-.135,.08,.22)),
      ('thigh.R',(.125,.90,0),(.135,.48,.015)),('calf.R',(.135,.48,.015),(.135,.13,0)),('foot.R',(.135,.13,0),(.135,.08,.22)),
    ]
    pp=np.asarray(pos,float)
    ds=[]
    for name,a,b in segs:
        a=np.asarray(a);ba=np.asarray(b)-a; rel=pp-a
        t=np.clip((rel@ba)/(ba@ba+1e-9),0,1); closest=a+t[:,None]*ba
        ds.append(np.sum((pp-closest)**2,axis=1))
    d=np.stack(ds,axis=1)
    # body influences use slightly wider blend in shoulders and hips
    scaled=np.exp(-d/(2*.13**2))
    if style=='hollow': scaled=np.exp(-d/(2*.11**2))
    top=np.argsort(-scaled,axis=1)[:,:4]
    w=np.take_along_axis(scaled,top,axis=1); w=w/(w.sum(axis=1,keepdims=True)+1e-9)
    indices=np.zeros((len(pos),4),np.uint16); weights=np.zeros((len(pos),4),np.float32)
    names=[s[0] for s in segs]
    for i in range(4):
        indices[:,i]=[BONE_INDEX[names[k]] for k in top[:,i]]; weights[:,i]=w[:,i]
    return indices,weights

def prim_from_geom(geom, material, bone, style='knight', deform=False):
    p=np.asarray(geom['positions'],np.float32); f=np.asarray(geom['indices'],np.uint32).reshape(-1,3); n=np.asarray(geom['normals'],np.float32); uv=np.asarray(geom['uvs'],np.float32)
    if deform: joints,weights=make_joint_data(p,None,style)
    else: joints,weights=make_joint_data(p,bone,style)
    return {'positions':p,'indices':f.reshape(-1),'normals':n,'uvs':uv,'joints':joints,'weights':weights,'material':material}

def geom_from_multiple(items):
    g=new_geom()
    for item in items: append_geom(g,item)
    return g

def add_sphere(g, c, s, seg=24, rings=16): append_geom(g,sphere_geom(c,s,seg,rings))
def add_tube(g,a,b,rx,rz,seg=20,rings=6): append_geom(g,make_tube(a,b,rx,rz,seg,rings))

# ---------- Character meshes ----------
def create_character(style):
    glb=GLB()
    # materials
    def uri(path): return path
    steel=glb.material('Weathered steel plate','/assets/materials/weathered_steel_basecolor.jpg','/assets/materials/weathered_steel_normal.webp','/assets/materials/weathered_steel_orm.webp',metallic=.82,roughness=.63)
    bronze=glb.material('Aged bronze','/assets/materials/weathered_steel_basecolor.jpg','/assets/materials/weathered_steel_normal.webp','/assets/materials/weathered_steel_orm.webp',color=(.56,.36,.16,1),metallic=.74,roughness=.52)
    skin_base='undead_skin' if style in ('hollow','graveknight') else 'skin'
    skin=glb.material('Anatomical skin',f'/assets/materials/character/{skin_base}_basecolor.webp',f'/assets/materials/character/{skin_base}_normal.webp',f'/assets/materials/character/{skin_base}_orm.webp',metallic=0,roughness=.88)
    clothname='charcoal_cloth' if style in ('witness','hollow','graveknight') else 'oxblood_cloth'
    cloth=glb.material('Heavy woven cloth',f'/assets/materials/character/{clothname}_basecolor.webp',f'/assets/materials/character/{clothname}_normal.webp',f'/assets/materials/character/{clothname}_orm.webp',metallic=0,roughness=.94,double=True)
    leather=glb.material('Dark worn leather','/assets/materials/character/dark_leather_basecolor.webp','/assets/materials/character/dark_leather_normal.webp','/assets/materials/character/dark_leather_orm.webp',metallic=0,roughness=.82)
    mail=glb.material('Riveted chainmail','/assets/materials/character/chainmail_basecolor.png','/assets/materials/character/chainmail_normal.webp','/assets/materials/character/chainmail_orm.webp',metallic=.72,roughness=.62)
    dark=glb.material('Blackened metal','/assets/materials/weathered_steel_basecolor.jpg','/assets/materials/weathered_steel_normal.webp','/assets/materials/weathered_steel_orm.webp',color=(.28,.31,.32,1),metallic=.78,roughness=.72)
    glow=glb.material('Runic ember','/assets/materials/weathered_steel_basecolor.jpg','/assets/materials/weathered_steel_normal.webp','/assets/materials/weathered_steel_orm.webp',color=(.42,.12,.04,1),metallic=.45,roughness=.28,emissive=(.12,.025,.004))

    # nodes: scene wrapper, mesh transforms, skeleton root then 35 direct joints
    # Keep all joints at the same skeleton root to make runtime physics pose updates unambiguous.
    glb.nodes.append({'name':'CharacterRoot','children':[]}); scene_root=0
    bone_nodes=[]
    skel_node=len(glb.nodes); glb.nodes.append({'name':'SkeletonRoot','children':[]}); glb.nodes[scene_root]['children'].append(skel_node)
    inverse_bind=[]
    # Each direct joint is a transform at a meaningful anatomical anchor; bind matrices are TRS inverse.
    for name,pos,axis in BONE_DEFS:
        q=quat_from_y(axis)
        idx=len(glb.nodes)
        glb.nodes.append({'name':name,'translation':list(pos),'rotation':q.tolist()})
        glb.nodes[skel_node]['children'].append(idx); bone_nodes.append(idx)
        # inverse T*R
        x,y,z,w=q
        R=np.array([[1-2*(y*y+z*z),2*(x*y-z*w),2*(x*z+y*w)],
                    [2*(x*y+z*w),1-2*(x*x+z*z),2*(y*z-x*w)],
                    [2*(x*z-y*w),2*(y*z+x*w),1-2*(x*x+y*y)]],float)
        invR=R.T; invT=-invR@np.asarray(pos,float)
        M=np.eye(4); M[:3,:3]=invR; M[:3,3]=invT
        inverse_bind.append(M.T.reshape(-1).tolist()) # glTF column-major
    # Mesh creation helper: every mesh node shares skin 0, with geometry in character-local coordinates.
    def add_skinned_mesh(name, geom, material, bone=None, deform=False):
        prim=prim_from_geom(geom,material,bone,style,deform)
        node=glb.add_mesh(name,[prim],name,0); glb.nodes[scene_root]['children'].append(node)
        return node

    # Continuous, blended body volume (skin vertex weights over all anatomical joints).
    verts,faces,normals,uv=body_surface(style)
    # Split the continuous anatomical surface into skinned anatomical sections.
    # The seams share the exact same rest-space vertices/normals, so the figure reads
    # as one body, but individual limbs can disappear when the physical injury solver
    # marks a limb severed.
    groups={name:[] for name in ['Body_Torso','Body_Head','Body_UpperArm_L','Body_Forearm_L','Body_Hand_L','Body_UpperArm_R','Body_Forearm_R','Body_Hand_R','Body_Thigh_L','Body_Calf_L','Body_Foot_L','Body_Thigh_R','Body_Calf_R','Body_Foot_R']}
    cent=verts[faces].mean(axis=1)
    for fi,c in enumerate(cent):
        x,y,z=c
        if y>1.57: name='Body_Head'
        elif y<.24 and z>.035 and abs(x)>.055: name='Body_Foot_L' if x<0 else 'Body_Foot_R'
        elif abs(x)>.255 and .72<y<1.57:
            side='L' if x<0 else 'R'
            if y>.99: name=f'Body_UpperArm_{side}'
            elif y<.90 and z>.085: name=f'Body_Hand_{side}'
            else: name=f'Body_Forearm_{side}'
        elif abs(x)>.045 and y<1.01:
            side='L' if x<0 else 'R'
            if y>.48: name=f'Body_Thigh_{side}'
            else: name=f'Body_Calf_{side}'
        else: name='Body_Torso'
        groups[name].append(faces[fi])
    for name,triangles in groups.items():
        if not triangles: continue
        tri=np.asarray(triangles,np.int32)
        used=np.unique(tri.reshape(-1)); remap=np.full(len(verts),-1,np.int32); remap[used]=np.arange(len(used))
        geom={'positions':verts[used].tolist(),'indices':remap[tri].reshape(-1).tolist(),'normals':normals[used].tolist(),'uvs':uv[used].tolist()}
        add_skinned_mesh(name,geom,skin,deform=True)

    # Anatomical facial features and underlayer meshes with dedicated rigid weights.
    face=new_geom()
    # brow ridges, small orbital rims, nose bridge and cheek definition (surface details).
    for s in [-1,1]:
        # orbital sockets, brow ridges, ears and cheek planes
        add_sphere(face,(s*.048,1.815,.108),(.034,.019,.014),18,10)
        add_sphere(face,(s*.12,1.80,.006),(.022,.045,.025),16,10)
        add_sphere(face,(s*.047,1.814,.122),(.015,.008,.006),14,8)
        add_tube(face,(s*.022,1.846,.112),(s*.078,1.84,.105),.008,.007,12,4)
        add_tube(face,(s*.03,1.74,.106),(s*.075,1.735,.094),.006,.005,10,4)
    add_sphere(face,(0,1.785,.142),(.018,.046,.025),18,12)
    add_tube(face,(-.038,1.735,.116),(.038,1.735,.116),.005,.004,12,4)
    if style in ('hollow','graveknight'):
        # exposed cheek/brow ridges and nasal bone create a gaunt, undead face
        for s in [-1,1]:
            add_tube(face,(s*.035,1.83,.118),(s*.085,1.79,.095),.009,.008,12,4)
    if face['positions']: add_skinned_mesh('Face_Details',face,bronze if style=='graveknight' else skin,'head')

    # Mail hauberk under the cuirass, visible at neck, waist and joints.
    if True:
        under=new_geom(); add_sphere(under,(0,1.25,-.008),(.231,.246,.135),32,18)
        add_skinned_mesh('Mail_Underlayer',under,mail,'spine')
    tunic=new_geom(); add_sphere(tunic,(0,1.22,-.006),(.239,.255,.142),30,18)
    add_skinned_mesh('Cloth_Undershirt',tunic,cloth,deform=True)
    for side,sgn in [('L',-1),('R',1)]:
        sleeve=new_geom()
        add_tube(sleeve,(sgn*.27,1.43,0),(sgn*.34,1.12,.02),.062,.064,18,8)
        add_tube(sleeve,(sgn*.34,1.12,.02),(sgn*.36,.89,.045),.049,.051,18,8)
        add_skinned_mesh(f'Cloth_Sleeve_{side}',sleeve,cloth,deform=True)
        legwrap=new_geom(); add_tube(legwrap,(sgn*.13,.91,0),(sgn*.135,.48,.015),.092,.096,18,8)
        add_tube(legwrap,(sgn*.135,.48,.015),(sgn*.135,.13,0),.068,.07,18,8)
        add_skinned_mesh(f'Cloth_LegWrap_{side}',legwrap,cloth,deform=True)

    # Armor chest cuirass: sculpted ellipsoidal front shell plus back plate, raised ribs and rivets.
    if True:
        chest=new_geom()
        # front/back shaped shells use baked mesh patch surfaces
        append_geom(chest,ellipsoid_patch((0,1.30,.035),(.252,.262,.125),'front',-1.02,1.02,-.66,1.02,40,26,.012))
        append_geom(chest,ellipsoid_patch((0,1.30,-.015),(.246,.255,.115),'back',-1.02,1.02,-.66,.98,36,22,.01))
        # central raised keel and lower lame
        add_tube(chest,(0,1.49,.153),(0,1.19,.151),.012,.009,12,6)
        add_sphere(chest,(0,1.085,.11),(.218,.075,.026),24,12)
        for s in [-1,1]:
            add_tube(chest,(s*.055,1.46,.145),(s*.13,1.28,.15),.008,.008,12,5)
            for y in [1.45,1.36,1.27,1.18]: add_sphere(chest,(s*.205,y,.118),(.01,.01,.006),10,8)
        add_skinned_mesh('Armor_Cuirass',chest,steel,'armor.chest')
        # gorget and shoulder transition
        gorget=new_geom(); append_geom(gorget,ellipsoid_patch((0,1.525,.0),(.19,.078,.135),'front',-1.0,1.0,-.15,.85,28,12,.009)); add_tube(gorget,(-.16,1.55,-.02),(.16,1.55,-.02),.012,.012,20,4)
        add_skinned_mesh('Armor_Gorget',gorget,steel,'armor.chest')
    # Interchangeable steel pauldrons and leather shoulder guards.
    for s,side in [(-1,'L'),(1,'R')]:
        g=new_geom()
        append_geom(g,ellipsoid_patch((s*.285,1.445,.005),(.14,.108,.115),'front',-1.3,1.3,-.78,.98,26,16,.01))
        add_sphere(g,(s*.285,1.48,-.02),(.125,.055,.102),22,12)
        for k in range(3):
            add_tube(g,(s*.285,1.39-k*.032,.03),(s*.285,1.39-k*.032,.092),.005,.005,10,4)
        for k in range(4): add_sphere(g,(s*.285+s*(k-1.5)*.045,1.48,.11),(.008,.008,.008),8,6)
        add_skinned_mesh(f'Armor_Pauldron_{side}',g,steel,f'armor.shoulder.{side}')
        lg=new_geom(); add_sphere(lg,(s*.285,1.44,-.005),(.12,.10,.125),22,14)
        add_tube(lg,(s*.285,1.39,.035),(s*.285,1.39,.09),.006,.006,12,4)
        add_skinned_mesh(f'Leather_Pauldron_{side}',lg,leather,f'armor.shoulder.{side}')

    # Bracers, segmented couters, gauntlets; each is a rigid, separate skin-weighted part.
    for side,sgn in [('L',-1),('R',1)]:
        fg=new_geom(); add_tube(fg,(sgn*.345,1.13,.018),(sgn*.36,.89,.045),.063,.067,24,10)
        add_tube(fg,(sgn*.35,1.12,.03),(sgn*.355,1.07,.03),.071,.071,24,4)
        add_sphere(fg,(sgn*.345,1.13,.03),(.073,.062,.071),20,12)
        for y in [1.08,.99,.91]:
            add_tube(fg,(sgn*.355,y,.045),(sgn*.365,y,.052),.067,.069,18,3)
        add_skinned_mesh(f'Armor_Vambrace_{side}',fg,steel,f'armor.forearm.{side}')
        lfg=new_geom(); add_tube(lfg,(sgn*.345,1.13,.018),(sgn*.36,.89,.045),.059,.062,20,8)
        add_skinned_mesh(f'Leather_Bracer_{side}',lfg,leather,f'armor.forearm.{side}')
        gg=new_geom(); add_sphere(gg,(sgn*.36,.82,.07),(.072,.083,.06),22,12)
        for j in range(4):
            x=sgn*.36+(j-1.5)*.025
            add_tube(gg,(x,.79,.1),(x,.735,.135),.012,.014,12,4)
        add_sphere(gg,(sgn*.305,.82,.085),(.028,.05,.03),14,8)
        add_skinned_mesh(f'Armor_Gauntlet_{side}',gg,steel,f'armor.gauntlet.{side}')
        lgg=new_geom(); add_sphere(lgg,(sgn*.36,.82,.07),(.066,.075,.055),20,12)
        for j in range(4):
            x=sgn*.36+(j-1.5)*.024; add_tube(lgg,(x,.79,.095),(x,.74,.128),.01,.011,10,4)
        add_skinned_mesh(f'Leather_Glove_{side}',lgg,leather,f'armor.gauntlet.{side}')

    # Tassets, knee cops and greaves
    for side,sgn in [('L',-1),('R',1)]:
        tg=new_geom()
        if style in ('knight','warden','graveknight'):
            append_geom(tg,ellipsoid_patch((sgn*.13,.83,.025),(.105,.19,.11),'front',-.9,.9,-.7,.8,16,12,.012))
            add_sphere(tg,(sgn*.135,.49,.075),(.09,.085,.09),20,12)
            add_tube(tg,(sgn*.135,.47,.115),(sgn*.135,.20,.105),.073,.078,20,10)
            mat=steel
        else:
            add_tube(tg,(sgn*.135,.47,.045),(sgn*.135,.17,.03),.076,.073,20,8);mat=steel
        add_skinned_mesh(f'Armor_Leg_{side}',tg,mat,f'armor.greave.{side}')
        mg=new_geom(); add_tube(mg,(sgn*.125,.88,0),(sgn*.135,.48,.015),.102,.101,20,8)
        add_tube(mg,(sgn*.135,.48,.015),(sgn*.135,.13,0),.075,.076,20,8)
        add_skinned_mesh(f'Mail_Chausses_{side}',mg,mail,f'armor.greave.{side}')

    # Interchangeable helmet and hood meshes are both present in every rig; the
    # equipment system toggles the correct one when a player changes head armor.
    helm=new_geom(); add_sphere(helm,(0,1.82,-.005),(.139,.15,.135),32,20)
    append_geom(helm,ellipsoid_patch((0,1.82,.005),(.146,.153,.14),'front',-1.24,1.24,-.62,.85,28,18,.01))
    add_tube(helm,(-.125,1.87,.055),(.125,1.87,.055),.015,.013,20,4)
    visor=new_geom(); add_sphere(visor,(0,1.785,.125),(.12,.08,.035),24,14)
    add_tube(visor,(-.103,1.81,.152),(.103,1.81,.152),.012,.009,18,4)
    add_tube(visor,(0,1.84,.158),(0,1.70,.155),.012,.012,12,4)
    for side in [-1,1]:
        add_sphere(visor,(side*.125,1.76,.055),(.035,.09,.07),18,12)
        for k in range(4): add_sphere(visor,(side*.108,1.78+k*.018,.144),(.005,.005,.004),8,5)
    add_skinned_mesh('Armor_Helmet_Visor',visor,dark,'armor.helmet')
    add_skinned_mesh('Armor_Helmet_Shell',helm,steel,'armor.helmet')
    hood=new_geom()
    append_geom(hood,ellipsoid_patch((0,1.82,-.025),(.16,.19,.17),'back',-1.42,1.42,-.28,1.52,30,22,.014))
    # Folded face opening and a heavy rear cowl that falls onto the shoulders.
    add_tube(hood,(-.118,1.78,.09),(-.085,1.68,.12),.018,.018,12,5)
    add_tube(hood,(.118,1.78,.09),(.085,1.68,.12),.018,.018,12,5)
    add_tube(hood,(-.11,1.69,.10),(0,1.64,.105),.016,.018,12,5)
    add_tube(hood,(0,1.64,.105),(.11,1.69,.10),.016,.018,12,5)
    add_tube(hood,(-.12,1.62,-.02),(-.20,1.43,-.10),.035,.04,14,6)
    add_tube(hood,(.12,1.62,-.02),(.20,1.43,-.10),.035,.04,14,6)
    add_skinned_mesh('Cloth_Hood',hood,cloth,'cloth.hood')
    if style=='hunter':
        cap=new_geom(); add_sphere(cap,(0,1.87,-.03),(.17,.05,.18),24,12)
        add_skinned_mesh('Hunter_Leather_Cap',cap,leather,'cloth.hood')

    # Cloth belt, split tabard and cloak as a vertex-weighted cloth surface with four spring joints.
    robe=new_geom(); add_sphere(robe,(0,.93,-.005),(.225,.15,.145),24,14)
    add_skinned_mesh('Cloth_BeltWrap',robe,leather,'armor.chest')
    tab=new_geom()
    for sgn in [-1,1]:
        # layered skirt panels at both hips
        add_tube(tab,(sgn*.12,.96,.08),(sgn*.14,.42,.095),.08,.035,16,8)
    add_skinned_mesh('Cloth_Split_Tassets',tab,cloth,'cloth.robe')
    # Front heraldic tabard: two slightly curved panels with a worn tree/branch sigil.
    tabard=new_geom(); rows_t,cols_t=14,8
    for side,offset in [('L',-.075),('R',.075)]:
        base=len(tabard['positions'])
        for j in range(rows_t+1):
            vj=j/rows_t; y=1.18-vj*.63
            width=.071*(1-.16*vj)
            for i in range(cols_t+1):
                ui=i/cols_t; x=offset+(ui-.5)*width*2
                z=.145+.016*np.sin(ui*np.pi)+.018*np.sin(vj*np.pi*2+ui*2)
                tabard['positions'].append([x,y,z]);tabard['normals'].append([0,0,1]);tabard['uvs'].append([ui,vj])
        for j in range(rows_t):
            for i in range(cols_t):
                a=base+j*(cols_t+1)+i;b=a+1;d=a+cols_t+1;c=d+1
                tabard['indices'].extend([[a,d,b],[b,d,c]])
    # Emblem lines (etched/brass thread) on the centre of the tabard.
    emblem=new_geom()
    add_tube(emblem,(0,1.08,.165),(0,.79,.165),.006,.005,10,4)
    for y in [.88,.96,1.035]:
        add_tube(emblem,(0,y,.166),(-.044,y+.035,.166),.004,.004,8,3)
        add_tube(emblem,(0,y,.166),(.044,y+.035,.166),.004,.004,8,3)
    add_tube(emblem,(-.04,.85,.166),(0,.81,.166),.004,.004,8,3)
    add_tube(emblem,(.04,.85,.166),(0,.81,.166),.004,.004,8,3)
    add_skinned_mesh('Cloth_Heraldic_Tabard',tabard,cloth,deform=True)
    add_skinned_mesh('Tabard_Emblem',emblem,bronze,'cloth.robe')

    cape = new_geom(); cape_pos=[];cape_norm=[];cape_uv=[];cape_faces=[]
    rows,cols=16,12
    for j in range(rows+1):
        v=j/rows
        for i in range(cols+1):
            u=i/cols; x=(u-.5)*(.45+v*.11)
            y=1.53-v*1.25 + (0.025*np.sin(u*math.pi*8) if v>.84 else 0)
            z=-.13-v*.31 - .045*np.sin(u*np.pi*4+v*4) - .065*np.sin(v*math.pi) + .018*np.sin(u*np.pi*8+v*2)
            # cloth scallops and wind folds
            y+=.025*np.sin(u*np.pi*6+v*5)*v
            cape_pos.append([x,y,z]); cape_norm.append([0,0,-1]); cape_uv.append([u,v])
    for j in range(rows):
        for i in range(cols):
            a=j*(cols+1)+i;b=a+1;d=a+cols+1;c=d+1
            cape_faces.extend([[a,b,d],[b,c,d]])
    cape['positions']=np.asarray(cape_pos,np.float32).tolist();cape['indices']=np.asarray(cape_faces,np.int32).reshape(-1).tolist();cape['normals']=np.asarray(cape_norm,np.float32).tolist();cape['uvs']=np.asarray(cape_uv,np.float32).tolist()
    # cape bone weights blend between vertical sections
    cape_prim=prim_from_geom(cape,cloth,None,style,False)
    # overwrite joints / weights by vertical weight distribution
    vcoords=np.asarray(cape_pos)[:,1]
    weights=np.zeros((len(cape_pos),4),np.float32); joints=np.zeros((len(cape_pos),4),np.uint16)
    cape_bones=['cape.top','cape.mid','cape.lower','cape.tip']; bounds=[1.53,1.11,.69,.28]
    for i,y in enumerate(vcoords):
        nearest=np.argsort(np.abs(np.asarray(bounds)-y))[:2]
        ds=np.abs(np.asarray(bounds)[nearest]-y); ww=1/(ds+.07);ww/=ww.sum()
        for k in range(2): joints[i,k]=BONE_INDEX[cape_bones[nearest[k]]];weights[i,k]=ww[k]
    cape_prim['joints']=joints;cape_prim['weights']=weights
    capenode=glb.add_mesh('Cloth_Physics_Cape',[cape_prim],'Cloth_Physics_Cape',0);glb.nodes[scene_root]['children'].append(capenode)

    # Unique adornments per archetype
    ornaments=new_geom()
    if style in ('warden','graveknight'):
        # heavy shoulder ridge spikes and broken crest
        for s in [-1,1]:
            add_tube(ornaments,(s*.28,1.49,.02),(s*.38,1.62,-.01),.035,.035,12,5)
            add_tube(ornaments,(s*.31,1.47,-.02),(s*.47,1.53,-.02),.024,.024,12,5)
        add_tube(ornaments,(0,1.95,-.01),(0,2.12,-.08),.026,.026,12,6)
    elif style=='hunter':
        # quiver and leather shoulder straps
        add_tube(ornaments,(.20,1.30,-.16),(.23,.78,-.25),.05,.05,16,8)
        for i in range(5): add_tube(ornaments,(.2+i*.012,1.30,-.16),(.23+i*.012,1.54,-.15),.008,.008,8,3)
    elif style=='pyro':
        # ritual medallion and hanging vial harness
        add_sphere(ornaments,(0,1.28,.175),(.045,.055,.018),18,12)
        add_tube(ornaments,(-.18,1.48,.08),(.16,1.1,.08),.012,.012,12,6)
    elif style=='witness':
        add_sphere(ornaments,(0,1.27,.17),(.035,.035,.018),16,10)
        add_tube(ornaments,(-.2,1.42,-.04),(.2,1.2,-.04),.012,.012,12,6)
    elif style=='hollow':
        # exposed rib arcs and broken bone spikes
        for y in [1.35,1.27,1.19]:
            add_tube(ornaments,(-.18,y,.08),(-.03,y-.03,.14),.012,.011,12,4)
            add_tube(ornaments,(.18,y,.08),(.03,y-.03,.14),.012,.011,12,4)
        for s in [-1,1]: add_tube(ornaments,(s*.24,1.44,0),(s*.34,1.60,-.02),.018,.018,10,4)
    if ornaments['positions']:
        add_skinned_mesh('Character_Ornaments',ornaments,bronze if style in ('warden','graveknight','pyro') else leather,'armor.chest')

    # Create inverse bind matrices for each joint (already accumulated from bind pose)
    # Bone positions/orientations are direct children of skeleton root; no parent transforms.
    ibm=[]
    for name,pos,axis in BONE_DEFS:
        q=quat_from_y(axis); x,y,z,w=q
        R=np.array([[1-2*(y*y+z*z),2*(x*y-z*w),2*(x*z+y*w)],
                    [2*(x*y+z*w),1-2*(x*x+z*z),2*(y*z-x*w)],
                    [2*(x*z-y*w),2*(y*z+x*w),1-2*(x*x+y*y)]],float)
        M=np.eye(4); M[:3,:3]=R; M[:3,3]=np.asarray(pos,float)
        ibm.append(np.linalg.inv(M).T.reshape(-1).tolist())
    file=OUT/f'{style}.glb'
    glb.save(file, [scene_root], bone_nodes, skel_node, ibm)
    return file

if __name__=='__main__':
    for style in ['knight','pyro','hunter','witness','hollow','graveknight']:
        p=create_character(style)
        print(p.name, p.stat().st_size, flush=True)
