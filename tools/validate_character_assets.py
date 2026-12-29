#!/usr/bin/env python3
"""Validate Ashes and Iron skinned GLB character assets and external texture references."""
import json, struct, sys
from pathlib import Path
import numpy as np
import trimesh
ROOT=Path(__file__).resolve().parents[1]
ASSET=ROOT/'public/assets/characters'
EXPECTED={'knight','pyro','hunter','witness','hollow','graveknight'}
errors=[]
for path in sorted(ASSET.glob('*.glb')):
    data=path.read_bytes()
    if len(data)<20:
        errors.append(f'{path.name}: too small'); continue
    magic,version,total=struct.unpack('<III',data[:12])
    if magic!=0x46546C67 or version!=2 or total!=len(data):
        errors.append(f'{path.name}: invalid GLB header'); continue
    json_len,chunk_type=struct.unpack('<II',data[12:20])
    if chunk_type!=0x4E4F534A:
        errors.append(f'{path.name}: missing JSON chunk'); continue
    doc=json.loads(data[20:20+json_len])
    if 'skins' not in doc or len(doc['skins'])!=1:
        errors.append(f'{path.name}: expected exactly one skin'); continue
    skin=doc['skins'][0]
    if len(skin['joints'])!=35:
        errors.append(f'{path.name}: expected 35 joints, found {len(skin["joints"])}')
    bone_names=[doc['nodes'][i]['name'] for i in skin['joints']]
    for required in ['pelvis','spine','chest','neck','head','shoulder.L','forearm.L','shoulder.R','forearm.R','thigh.L','calf.L','thigh.R','calf.R','armor.chest','cape.top','cape.mid','cape.lower','cape.tip']:
        if required not in bone_names: errors.append(f'{path.name}: missing bone {required}')
    binary_off=20+json_len
    bin_len,bin_type=struct.unpack('<II',data[binary_off:binary_off+8])
    binary=data[binary_off+8:binary_off+8+bin_len]
    accessors=doc['accessors']; views=doc['bufferViews']
    def accessor_array(index):
        a=accessors[index]; v=views[a['bufferView']]
        off=v.get('byteOffset',0)+a.get('byteOffset',0)
        c=a['componentType']; typ=a['type']
        dtype={5126:'<f4',5125:'<u4',5123:'<u2',5121:'u1'}.get(c)
        if dtype is None: raise ValueError(f'component {c}')
        n={'SCALAR':1,'VEC2':2,'VEC3':3,'VEC4':4,'MAT4':16}[typ]
        arr=np.frombuffer(binary,dtype=dtype,count=a['count']*n,offset=off)
        return arr.reshape(a['count'],n)
    totalverts=0; totaltris=0
    for mesh in doc.get('meshes',[]):
        for prim in mesh['primitives']:
            attrs=prim['attributes']
            for key in ['POSITION','NORMAL','TEXCOORD_0','JOINTS_0','WEIGHTS_0']:
                if key not in attrs: errors.append(f'{path.name}/{mesh["name"]}: missing {key}')
            if not all(k in attrs for k in ['POSITION','JOINTS_0','WEIGHTS_0']): continue
            pos=accessor_array(attrs['POSITION']); joints=accessor_array(attrs['JOINTS_0']); weights=accessor_array(attrs['WEIGHTS_0'])
            totalverts+=len(pos); totaltris+=accessors[prim['indices']]['count']//3
            if len(joints)!=len(pos) or len(weights)!=len(pos): errors.append(f'{path.name}/{mesh["name"]}: attribute vertex counts differ')
            if np.any(joints>=len(skin['joints'])): errors.append(f'{path.name}/{mesh["name"]}: joint index out of range')
            sums=weights.sum(axis=1)
            if np.any(np.abs(sums-1)>0.002): errors.append(f'{path.name}/{mesh["name"]}: weights do not sum to one')
            if not np.isfinite(pos).all() or not np.isfinite(weights).all(): errors.append(f'{path.name}/{mesh["name"]}: non-finite vertex data')
    for image in doc.get('images',[]):
        uri=image.get('uri','')
        if uri.startswith('data:'): continue
        resolved=(ROOT/'public'/uri.lstrip('/')) if uri.startswith('/') else (path.parent/uri).resolve()
        if not resolved.exists(): errors.append(f'{path.name}: missing texture {uri}')
    scene=trimesh.load(path,force='scene',process=False)
    if not scene.geometry: errors.append(f'{path.name}: no geometry')
    bounds=scene.bounds
    if not np.isfinite(bounds).all() or bounds[1,1]<1.8: errors.append(f'{path.name}: implausible body bounds {bounds}')
    print(f'{path.name:16} joints={len(skin["joints"]):2} meshes={len(doc["meshes"]):2} vertices={totalverts:6} triangles={totaltris:6} bytes={len(data):,}')
missing=EXPECTED-{p.stem for p in ASSET.glob('*.glb')}
for name in sorted(missing): errors.append(f'missing expected asset: {name}.glb')
if errors:
    print('\nVALIDATION ERRORS:')
    for e in errors: print(' -',e)
    sys.exit(1)
print('\nAll character assets passed glTF, skin-weight, joint and texture-reference checks.')
