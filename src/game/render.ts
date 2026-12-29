import { Engine } from "@babylonjs/core/Engines/engine";
import { SceneLoader } from "@babylonjs/core/Loading/sceneLoader";
import type { AssetContainer } from "@babylonjs/core/assetContainer";
import { Bone } from "@babylonjs/core/Bones/bone";
import { Skeleton } from "@babylonjs/core/Bones/skeleton";
import "@babylonjs/loaders/glTF";
import { Scene } from "@babylonjs/core/scene";
import { FreeCamera } from "@babylonjs/core/Cameras/freeCamera";
import { HemisphericLight } from "@babylonjs/core/Lights/hemisphericLight";
import { DirectionalLight } from "@babylonjs/core/Lights/directionalLight";
import { PointLight } from "@babylonjs/core/Lights/pointLight";
import { ShadowGenerator } from "@babylonjs/core/Lights/Shadows/shadowGenerator";
import "@babylonjs/core/Lights/Shadows/shadowGeneratorSceneComponent";
import { GlowLayer } from "@babylonjs/core/Layers/glowLayer";
import { MeshBuilder } from "@babylonjs/core/Meshes/meshBuilder";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { VertexData } from "@babylonjs/core/Meshes/mesh.vertexData";
import "@babylonjs/core/Meshes/instancedMesh";
import type { InstancedMesh } from "@babylonjs/core/Meshes/instancedMesh";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { PBRMaterial } from "@babylonjs/core/Materials/PBR/pbrMaterial";
import { DynamicTexture } from "@babylonjs/core/Materials/Textures/dynamicTexture";
import { CubeTexture } from "@babylonjs/core/Materials/Textures/cubeTexture";
import { Texture } from "@babylonjs/core/Materials/Textures/texture";
import { Color3, Color4 } from "@babylonjs/core/Maths/math.color";
import { Quaternion, Vector3, Vector4 } from "@babylonjs/core/Maths/math.vector";

import { add, clamp, flatDist, len, lerp, mul, norm, rng, rotY, sub, v, type V3 } from "./math";
import { ARMOR, WEAPONS, type Material, type Zone } from "./data";
import { gripWorld, hasWeapon, shieldWorld, weaponLength, type Fighter } from "./fighter";
import { MAP, WATER, collideWalls, type Fx, type World } from "./world";

type Shape = "cyl" | "taper" | "capsule" | "blade" | "sphere" | "box" | "cone" | "gem";
interface Particle { m: InstancedMesh; vel: V3; ttl: number; gravity: number; size: number; shrink: boolean }
interface AshMote { m: InstancedMesh; phase: number; radius: number; height: number; drift: number; speed: number }

const UP = new Vector3(0, 1, 0);
const V = (p: V3) => new Vector3(p.x, p.y, p.z);
const orient = (node: { rotationQuaternion: Quaternion | null }, dir: V3) => {
  if (!node.rotationQuaternion) node.rotationQuaternion = new Quaternion();
  const d = V(norm(dir));
  if (d.y < -0.9999) Quaternion.RotationAxisToRef(new Vector3(1, 0, 0), Math.PI, node.rotationQuaternion);
  else Quaternion.FromUnitVectorsToRef(UP, d, node.rotationQuaternion);
};

interface ArmorSpring {
  position: Vector3;
  velocity: Vector3;
  rotation: Quaternion;
  stiffness: number;
  damping: number;
}
interface RiggedCharacter {
  root: TransformNode;
  skeletonRoot: TransformNode;
  skeleton: Skeleton;
  bones: Map<string, Bone>;
  meshes: Mesh[];
  springs: Map<string, ArmorSpring>;
  meshByName: Map<string, Mesh>;
  visibilitySignature: string;
}

interface FighterView {
  rig?: RiggedCharacter;
  rigLoading?: boolean;
  rigFailed?: boolean;
  bones: { m: InstancedMesh; a: number; b: number; r: number }[];
  armor: { m: InstancedMesh; a: number; b: number; r: number; zone: Zone; from: number; to: number; mat: string }[];
  head: InstancedMesh;
  cape: Mesh | null;
  helm: TransformNode;
  helmId: string;
  extras: InstancedMesh[];
  joints: InstancedMesh[];
  weapon: TransformNode;
  weaponKey: string;
  shield: TransformNode | null;
  marker: InstancedMesh | null;
  flame: InstancedMesh;
  trailT: number;
  graveDetails: InstancedMesh[];
  fallbackDisposed?: boolean;
}

export class Renderer {
  engine: Engine;
  scene: Scene;
  camera: FreeCamera;
  private shadows: ShadowGenerator;
  private sun: DirectionalLight;
  private mats = new Map<string, PBRMaterial>();
  private surfaceTextures = new Map<string, DynamicTexture>();
  private imageTextures = new Map<string, Texture>();
  private templates = new Map<string, Mesh>();
  private views = new Map<number, FighterView>();
  private characterAssetLoads = new Map<string, Promise<AssetContainer>>();
  private particles: Particle[] = [];
  private motes: AshMote[] = [];
  private decals: InstancedMesh[] = [];
  private dynamic = new Map<string, TransformNode>();
  private shrineViews: { crystal: InstancedMesh; ring: Mesh; mat: PBRMaterial }[] = [];
  private relicViews: { crystal: InstancedMesh; barrier: Mesh }[] = [];
  private camPos = new Vector3(0, 4, -6);
  private camTarget = new Vector3(0, 1.3, 0);
  private currentDistance = 3.4;
  private torchLights: PointLight[] = [];
  private torchSpots: Vector3[] = [];
  camDistance = 3.4;
  private glow!: GlowLayer;
  private slowTime = 0;
  private recoveryTime = 0;
  private lowQuality = false;
  private renderFrame = 0;

  constructor(private canvas: HTMLCanvasElement, private world: World) {
    this.engine = new Engine(canvas, true, { preserveDrawingBuffer: false, stencil: true });
    // Render at CSS resolution by default; high-DPI supersampling was a needless GPU cost.
    this.engine.setHardwareScalingLevel(1.0);
    const scene = (this.scene = new Scene(this.engine));
    scene.clearColor = new Color4(0.045, 0.05, 0.075, 1);
    scene.fogMode = Scene.FOGMODE_EXP2;
    scene.fogDensity = 0.017;
    scene.fogColor = new Color3(0.07, 0.075, 0.105);
    scene.ambientColor = new Color3(0.42, 0.46, 0.54);
    // Original bundled six-face dusk cubemap: no CDN call or network dependency at runtime.
    // It supplies image-based reflections to PBR steel, bronze, leather and wet surfaces.
    scene.environmentTexture = new CubeTexture("/assets/env/ash-dusk", scene);
    scene.environmentIntensity = 0.62;
    // The uploaded panoramic sky is used for the visible background; the cubemap above
    // remains the image-based reflection source for physically based materials.
    const skybox = MeshBuilder.CreateSphere("ash-dusk-skybox", { diameter: 900, segments: 48 }, scene);
    const skyMaterial = new StandardMaterial("ash-dusk-sky-material", scene);
    skyMaterial.backFaceCulling = false;
    skyMaterial.disableLighting = true;
    skyMaterial.diffuseColor = Color3.Black();
    skyMaterial.specularColor = Color3.Black();
    const skyTexture = this.imageTexture("/assets/sky-panorama.webp", 1, 1, true);
    skyMaterial.emissiveTexture = skyTexture;
    skyMaterial.emissiveColor = Color3.White();
    skybox.material = skyMaterial;
    skybox.infiniteDistance = true;
    skybox.isPickable = false;
    skybox.applyFog = false;
    skybox.renderingGroupId = 0;
    scene.imageProcessingConfiguration.toneMappingEnabled = true;
    scene.imageProcessingConfiguration.toneMappingType = 1;
    scene.imageProcessingConfiguration.exposure = 1.12;
    scene.imageProcessingConfiguration.contrast = 1.28;
    scene.imageProcessingConfiguration.vignetteEnabled = true;
    scene.imageProcessingConfiguration.vignetteWeight = 1.25;
    scene.imageProcessingConfiguration.vignetteColor = new Color4(0.015, 0.012, 0.018, 1);

    this.camera = new FreeCamera("cam", new Vector3(0, 3.1, -5.2), scene);
    this.camera.fov = 0.92;
    this.camera.minZ = 0.08;
    this.camera.maxZ = 180;
    this.camera.inertia = 0;

    const hemi = new HemisphericLight("h", new Vector3(0, 1, 0), scene);
    hemi.intensity = 0.9;
    hemi.diffuse = new Color3(0.62, 0.68, 0.86);
    hemi.groundColor = new Color3(0.24, 0.18, 0.15);
    this.sun = new DirectionalLight("moon", new Vector3(-0.45, -0.8, 0.4), scene);
    this.sun.intensity = 1.75;
    this.sun.diffuse = new Color3(0.83, 0.86, 1);
    this.sun.position = new Vector3(20, 35, -18);
    this.sun.autoUpdateExtends = false;
    this.sun.orthoLeft = this.sun.orthoBottom = -18;
    this.sun.orthoRight = this.sun.orthoTop = 18;
    this.sun.shadowMinZ = 1;
    this.sun.shadowMaxZ = 90;
    this.shadows = new ShadowGenerator(1024, this.sun);
    this.shadows.usePercentageCloserFiltering = true;
    this.shadows.filteringQuality = ShadowGenerator.QUALITY_MEDIUM;
    this.shadows.bias = 0.0015;
    this.shadows.normalBias = 0.035;
    this.shadows.darkness = 0.24;
    this.glow = new GlowLayer("glow", scene, { blurKernelSize: 32 });
    this.glow.intensity = 0.48;
    this.scene.skipPointerMovePicking = true;
    this.scene.autoClear = true;

    this.buildEnvironment();
    // A sparse layer of drifting ash gives the world depth without a costly particle emitter.
    const moteRng = rng(8021);
    for (let i = 0; i < 42; i++) {
      const ember = i % 7 === 0;
      const m = this.inst("sphere", ember ? "ember" : "dust", undefined, false);
      const size = ember ? 0.018 : 0.012 + moteRng() * 0.018;
      m.scaling.setAll(size);
      this.motes.push({
        m, phase: moteRng() * Math.PI * 2, radius: 3 + moteRng() * 13,
        height: 0.6 + moteRng() * 3.4, drift: (moteRng() - 0.5) * 2.5, speed: 0.08 + moteRng() * 0.22,
      });
    }
    for (let i = 0; i < 3; i++) {
      const l = new PointLight("torch" + i, Vector3.Zero(), scene);
      l.diffuse = new Color3(1, 0.55, 0.22);
      l.range = 14;
      l.intensity = 1.3;
      this.torchLights.push(l);
    }
  }

  /* ── materials & instancing ── */

  private imageTexture(path: string, uScale = 1, vScale = 1, gammaSpace = true): Texture {
    const key = `${path}|${uScale}|${vScale}|${gammaSpace}`;
    const cached = this.imageTextures.get(key);
    if (cached) return cached;
    const texture = new Texture(path, this.scene, false, true, Texture.TRILINEAR_SAMPLINGMODE);
    texture.wrapU = Texture.WRAP_ADDRESSMODE;
    texture.wrapV = Texture.WRAP_ADDRESSMODE;
    texture.uScale = uScale;
    texture.vScale = vScale;
    texture.gammaSpace = gammaSpace;
    texture.anisotropicFilteringLevel = 8;
    this.imageTextures.set(key, texture);
    return texture;
  }

  private applyMaterialMaps(material: PBRMaterial, family: "stone" | "metal", uScale = 1, vScale = 1) {
    const prefix = family === "stone" ? "stonewall" : "weathered_steel";
    material.albedoTexture = this.imageTexture(`/assets/materials/${prefix}_basecolor.jpg`, uScale, vScale, true);
    const normalMap = this.imageTexture(`/assets/materials/${prefix}_normal.webp`, uScale, vScale, false);
    material.bumpTexture = normalMap;
    normalMap.level = family === "stone" ? 0.62 : 0.34;
    material.metallicTexture = this.imageTexture(`/assets/materials/${prefix}_orm.webp`, uScale, vScale, false);
    material.useRoughnessFromMetallicTextureAlpha = false;
    material.useRoughnessFromMetallicTextureGreen = true;
    material.useMetallnessFromMetallicTextureBlue = true;
    material.useAmbientOcclusionFromMetallicTextureRed = true;
    material.metallic = 1;
    material.roughness = 1;
  }

  private mat(name: string, color: [number, number, number], opts: { spec?: number; power?: number; emissive?: [number, number, number]; alpha?: number; metallic?: number; roughness?: number } = {}) {
    let m = this.mats.get(name);
    if (m) return m;
    m = new PBRMaterial(name, this.scene);
    m.albedoColor = new Color3(...color);
    const surface = this.surfaceFamily(name);
    const metalDefault = surface === "metal" ? 0.72 : surface === "mail" ? 0.46 : surface === "stone" ? 0.04 : 0.015;
    const roughDefault = surface === "metal" ? (name === "rust" ? 0.72 : 0.29) : surface === "mail" ? 0.42 : surface === "leather" ? 0.76 : surface === "wood" ? 0.78 : surface === "skin" ? 0.66 : surface === "stone" ? 0.9 : surface === "fur" ? 0.92 : 0.88;
    m.metallic = opts.metallic ?? metalDefault;
    // Old specular values are translated into physically-based roughness so legacy
    // palette entries remain compatible while the renderer uses the PBR shader.
    m.roughness = opts.roughness ?? clamp(roughDefault - (opts.spec ?? 0) * 0.08, 0.2, 0.98);
    if (opts.emissive) m.emissiveColor = new Color3(...opts.emissive);
    if (opts.alpha !== undefined) {
      m.alpha = opts.alpha;
      m.transparencyMode = PBRMaterial.PBRMATERIAL_ALPHABLEND;
    }
    m.maxSimultaneousLights = 5;
    if (surface === "metal" || surface === "stone") {
      // The source maps already contain their own colour. Keep stone neutral and
      // tint the shared steel micro-detail per alloy instead of multiplying it by
      // the old flat palette values (which made every textured material muddy).
      const metalTints: Record<string, [number, number, number]> = {
        plate: [0.88, 0.91, 0.98], steel: [1, 1, 1], rust: [0.98, 0.66, 0.43],
        bronze: [1, 0.78, 0.47], iron: [0.78, 0.69, 0.64],
      };
      const tint: [number, number, number] = surface === "stone" ? [1, 1, 1] : (metalTints[name] ?? color);
      m.albedoColor = new Color3(...tint);
      if (surface === "metal") {
        m.enableSpecularAntiAliasing = true;
        if (["plate", "steel", "bronze"].includes(name)) {
          m.clearCoat.isEnabled = true;
          m.clearCoat.intensity = name === "steel" ? 0.28 : 0.16;
          m.clearCoat.roughness = name === "steel" ? 0.24 : 0.38;
        }
      }
      const scaleU = surface === "metal" ? 1.75 : 2.1;
      const scaleV = surface === "metal" ? 1.2 : 2.1;
      this.applyMaterialMaps(m, surface, scaleU, scaleV);
    } else if (surface) {
      const albedo = this.surfaceTexture(surface, false);
      const bump = this.surfaceTexture(surface, true);
      albedo.uScale = surface === "mail" ? 2.9 : 2.15;
      albedo.vScale = surface === "mail" ? 2.9 : 2.15;
      bump.uScale = albedo.uScale;
      bump.vScale = albedo.vScale;
      m.albedoTexture = albedo;
      bump.level = surface === "mail" ? 0.2 : surface === "cloth" ? 0.13 : 0.22;
      m.bumpTexture = bump;
    }
    this.mats.set(name, m);
    return m;
  }

  private surfaceFamily(name: string): string | null {
    if (["skin", "hollow", "fur"].includes(name)) return name;
    if (["under", "cloth", "team0", "team1", "team2", "roof", "ashen", "darkcloth"].includes(name)) return "cloth";
    if (["leather", "wood"].includes(name)) return name;
    if (["mail"].includes(name)) return "mail";
    if (["plate", "steel", "rust", "bronze", "iron"].includes(name)) return "metal";
    if (name === "stone") return "stone";
    return null;
  }

  /** Small, deterministic tileable material maps. They are generated once and shared by all meshes. */
  private surfaceTexture(family: string, bump: boolean): DynamicTexture {
    const key = `surface:${family}:${bump ? "bump" : "albedo"}`;
    const cached = this.surfaceTextures.get(key);
    if (cached) return cached;
    const size = 512;
    const tex = new DynamicTexture(key, size, this.scene, true);
    tex.wrapU = tex.wrapV = 1;
    const ctx = tex.getContext() as CanvasRenderingContext2D;
    const random = rng(family.length * 709 + (bump ? 37 : 11));
    const base = bump ? 128 : family === "metal" || family === "mail" ? 186 : family === "leather" || family === "wood" ? 165 : 176;
    ctx.fillStyle = `rgb(${base},${base},${base})`;
    ctx.fillRect(0, 0, size, size);
    if (family === "cloth") {
      for (let i = 0; i < size; i += 4) {
        const shade = Math.round((bump ? 10 : 18) + random() * 16);
        ctx.strokeStyle = `rgba(${shade},${shade},${shade},${bump ? 0.45 : 0.18})`;
        ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(i, 0); ctx.lineTo(i, size); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(0, i); ctx.lineTo(size, i); ctx.stroke();
      }
      for (let i = 0; i < 420; i++) {
        const shade = Math.round(random() * 55);
        ctx.fillStyle = `rgba(${shade},${shade},${shade},${bump ? 0.2 : 0.09})`;
        ctx.fillRect(random() * size, random() * size, 1 + random() * 2, 1 + random() * 2);
      }
    } else if (family === "leather") {
      for (let i = 0; i < 1700; i++) {
        const v = Math.round(random() * 95);
        ctx.fillStyle = `rgba(${v},${v},${v},${bump ? 0.24 : 0.12})`;
        ctx.beginPath(); ctx.ellipse(random() * size, random() * size, 0.5 + random() * 1.6, 0.5 + random() * 1.2, random() * 3, 0, Math.PI * 2); ctx.fill();
      }
      for (let i = 0; i < 16; i++) {
        ctx.strokeStyle = `rgba(45,35,28,${bump ? 0.35 : 0.14})`;
        ctx.lineWidth = 1 + random() * 1.4;
        ctx.beginPath(); ctx.moveTo(random() * size, random() * size); ctx.lineTo(random() * size, random() * size); ctx.stroke();
      }
    } else if (family === "metal") {
      for (let i = 0; i < 700; i++) {
        const x = random() * size, y = random() * size;
        const len = 2 + random() * 22;
        const shade = Math.round(random() * 110);
        ctx.strokeStyle = `rgba(${shade},${shade},${shade},${bump ? 0.34 : 0.18})`;
        ctx.lineWidth = bump ? 1 + random() * 1.2 : 0.5 + random();
        ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + len, y + (random() - 0.5) * 2.4); ctx.stroke();
      }
      for (let i = 0; i < 120; i++) {
        const x = random() * size, y = random() * size;
        ctx.fillStyle = `rgba(20,20,20,${bump ? 0.18 : 0.1})`;
        ctx.beginPath(); ctx.arc(x, y, 0.7 + random() * 1.5, 0, Math.PI * 2); ctx.fill();
      }
    } else if (family === "mail") {
      for (let y = -8; y < size + 8; y += 10) {
        for (let x = -8; x < size + 8; x += 10) {
          const ox = ((y / 10) % 2) * 5;
          ctx.strokeStyle = bump ? "rgba(35,35,35,0.75)" : "rgba(65,68,72,0.65)";
          ctx.lineWidth = 2.2;
          ctx.beginPath(); ctx.arc(x + ox, y, 4.2, 0.1, Math.PI * 1.9); ctx.stroke();
          ctx.strokeStyle = bump ? "rgba(235,235,235,0.75)" : "rgba(225,228,232,0.75)";
          ctx.lineWidth = 1.4;
          ctx.beginPath(); ctx.arc(x + ox + 1, y - 1, 3.5, Math.PI, Math.PI * 2); ctx.stroke();
        }
      }
    } else if (family === "skin") {
      // Fine pores and soft mottling keep exposed faces from reading as smooth plastic.
      for (let i = 0; i < 48; i++) {
        const x = random() * size, y = random() * size;
        const radius = 9 + random() * 34;
        const shade = bump ? 128 + (random() - 0.5) * 24 : 95 + random() * 75;
        ctx.fillStyle = `rgba(${shade},${shade},${shade},${bump ? 0.08 : 0.06})`;
        ctx.beginPath(); ctx.arc(x, y, radius, 0, Math.PI * 2); ctx.fill();
      }
      for (let i = 0; i < 1800; i++) {
        const shade = Math.round(80 + random() * 130);
        ctx.fillStyle = `rgba(${shade},${shade},${shade},${bump ? 0.18 : 0.12})`;
        ctx.beginPath(); ctx.arc(random() * size, random() * size, 0.4 + random() * 1.4, 0, Math.PI * 2); ctx.fill();
      }
    } else if (family === "hollow") {
      for (let i = 0; i < 95; i++) {
        const x = random() * size, y = random() * size;
        ctx.strokeStyle = `rgba(${bump ? 28 : 12},${bump ? 28 : 12},${bump ? 28 : 12},${bump ? 0.34 : 0.2})`;
        ctx.lineWidth = 1 + random() * 2.5;
        ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + (random() - 0.5) * 36, y + 8 + random() * 42); ctx.stroke();
      }
      for (let i = 0; i < 900; i++) {
        const shade = Math.round(random() * 110);
        ctx.fillStyle = `rgba(${shade},${shade},${shade},${bump ? 0.24 : 0.14})`;
        ctx.fillRect(random() * size, random() * size, 1 + random() * 3, 1 + random() * 3);
      }
    } else if (family === "fur") {
      for (let i = 0; i < 1800; i++) {
        const x = random() * size, y = random() * size;
        const shade = Math.round(45 + random() * 120);
        ctx.strokeStyle = `rgba(${shade},${shade},${shade},${bump ? 0.24 : 0.15})`;
        ctx.lineWidth = 0.5 + random() * 1.2;
        ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + (random() - 0.5) * 5, y + 2 + random() * 13); ctx.stroke();
      }
    } else if (family === "stone") {
      for (let i = 0; i < 90; i++) {
        const x = random() * size, y = random() * size;
        ctx.strokeStyle = `rgba(${bump ? 20 : 0},${bump ? 20 : 0},${bump ? 20 : 0},${bump ? 0.35 : 0.19})`;
        ctx.lineWidth = 1 + random() * 2;
        ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + (random() - 0.5) * 60, y + (random() - 0.5) * 60); ctx.stroke();
      }
      for (let i = 0; i < 2600; i++) {
        const shade = Math.round(random() * 100);
        ctx.fillStyle = `rgba(${shade},${shade},${shade},${bump ? 0.22 : 0.12})`;
        ctx.fillRect(random() * size, random() * size, 1 + random() * 3, 1 + random() * 3);
      }
    } else if (family === "wood") {
      for (let i = 0; i < 42; i++) {
        const yy = random() * size;
        ctx.strokeStyle = `rgba(${random() * 60},${random() * 45},${random() * 35},${bump ? 0.35 : 0.15})`;
        ctx.lineWidth = 1 + random() * 3;
        ctx.beginPath(); ctx.moveTo(0, yy); ctx.bezierCurveTo(size * 0.3, yy - 8, size * 0.65, yy + 8, size, yy + (random() - 0.5) * 8); ctx.stroke();
      }
      for (let i = 0; i < 6; i++) {
        ctx.strokeStyle = `rgba(30,20,12,${bump ? 0.3 : 0.16})`;
        ctx.beginPath(); ctx.ellipse(random() * size, random() * size, 5 + random() * 18, 2 + random() * 6, random(), 0, Math.PI * 2); ctx.stroke();
      }
    } else {
      for (let i = 0; i < 2600; i++) {
        const shade = Math.round(random() * 65);
        ctx.fillStyle = `rgba(${shade},${shade},${shade},${bump ? 0.2 : 0.1})`;
        ctx.fillRect(random() * size, random() * size, 1 + random() * 2, 1 + random() * 2);
      }
    }
    if (bump) {
      // Convert the generated height field into a tangent-space normal map.
      // Babylon's bumpTexture expects normals, not a greyscale height image.
      const image = ctx.getImageData(0, 0, size, size);
      const src = image.data;
      const out = new Uint8ClampedArray(src.length);
      const sample = (x: number, y: number) => src[(clamp(y, 0, size - 1) * size + clamp(x, 0, size - 1)) * 4] / 255;
      const strength = family === "metal" || family === "mail" ? 2.1 : 1.35;
      for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
        const dx = (sample(x - 1, y) - sample(x + 1, y)) * strength;
        const dy = (sample(x, y - 1) - sample(x, y + 1)) * strength;
        const nz = 1;
        const inv = 1 / Math.sqrt(dx * dx + dy * dy + nz * nz);
        const i = (y * size + x) * 4;
        out[i] = (dx * inv * 0.5 + 0.5) * 255;
        out[i + 1] = (dy * inv * 0.5 + 0.5) * 255;
        out[i + 2] = (nz * inv * 0.5 + 0.5) * 255;
        out[i + 3] = 255;
      }
      image.data.set(out);
      ctx.putImageData(image, 0, 0);
    }
    tex.update(false);
    this.surfaceTextures.set(key, tex);
    return tex;
  }

  private M(name: string): PBRMaterial {
    switch (name) {
      case "skin": return this.mat(name, [0.58, 0.43, 0.35], { spec: 0.18, power: 28 });
      case "under": return this.mat(name, [0.19, 0.16, 0.15]);
      case "cloth": return this.mat(name, [0.44, 0.35, 0.25]);
      case "ashen": return this.mat(name, [0.29, 0.24, 0.22]);
      case "darkcloth": return this.mat(name, [0.12, 0.14, 0.16]);
      case "leather": return this.mat(name, [0.26, 0.15, 0.08], { spec: 0.12 });
      case "mail": return this.mat(name, [0.33, 0.35, 0.38], { spec: 0.35, power: 8 });
      case "plate": return this.mat(name, [0.48, 0.5, 0.55], { spec: 0.9, power: 48, emissive: [0.035, 0.04, 0.05] });
      case "steel": return this.mat(name, [0.62, 0.65, 0.7], { spec: 1, power: 64, emissive: [0.09, 0.1, 0.12] });
      case "rust": return this.mat(name, [0.33, 0.2, 0.13], { spec: 0.2 });
      case "wood": return this.mat(name, [0.3, 0.19, 0.1]);
      case "bronze": return this.mat(name, [0.45, 0.32, 0.12], { spec: 0.7, power: 30 });
      case "team0": return this.mat(name, [0.62, 0.17, 0.08], { emissive: [0.12, 0.02, 0] });
      case "team1": return this.mat(name, [0.08, 0.27, 0.55], { emissive: [0, 0.03, 0.12] });
      case "team2": return this.mat(name, [0.2, 0.2, 0.15]);
      case "hollow": return this.mat(name, [0.34, 0.35, 0.29], { spec: 0.16, power: 18 });
      case "fur": return this.mat(name, [0.13, 0.11, 0.1], { spec: 0.08, power: 12 });
      case "ember": return this.mat(name, [0.2, 0.05, 0], { emissive: [1, 0.42, 0.08] });
      case "spark": return this.mat(name, [1, 0.8, 0.4], { emissive: [1, 0.75, 0.3] });
      case "blood": return this.mat(name, [0.3, 0.01, 0.01], { emissive: [0.08, 0, 0] });
      case "rift": return this.mat(name, [0.12, 0.34, 0.4], { emissive: [0.03, 0.2, 0.24], alpha: 0.82 });
      case "dust": return this.mat(name, [0.35, 0.32, 0.29], { alpha: 0.55 });
      case "dark": return this.mat(name, [0.02, 0.02, 0.02]);
      case "leaf": return this.mat(name, [0.07, 0.13, 0.09]);
      case "roof": return this.mat(name, [0.16, 0.09, 0.08]);
      case "iron": return this.mat(name, [0.3, 0.24, 0.22], { spec: 0.6, emissive: [0.12, 0.05, 0.02] });
      case "stone": return this.mat(name, [0.36, 0.35, 0.33], { spec: 0.12, power: 18 });
      default: return this.mat(name, [0.5, 0.5, 0.5]);
    }
  }

  private template(shape: Shape, mat: string, shadow = true) {
    const key = shape + ":" + mat;
    let t = this.templates.get(key);
    if (t) return t;
    const s = this.scene;
    t =
      shape === "cyl" ? MeshBuilder.CreateCylinder(key, { height: 1, diameter: 2, tessellation: 40 }, s)
      : shape === "taper" ? MeshBuilder.CreateCylinder(key, { height: 1, diameterBottom: 1.75, diameterTop: 2.05, tessellation: 40 }, s)
      : shape === "capsule" ? MeshBuilder.CreateCapsule(key, { height: 4, radius: 1, tessellation: 32, capSubdivisions: 8 }, s)
      : shape === "blade" ? MeshBuilder.CreateCylinder(key, { height: 1, diameterBottom: 1.65, diameterTop: 2.05, tessellation: 4 }, s)
      : shape === "cone" ? MeshBuilder.CreateCylinder(key, { height: 1, diameterBottom: 2, diameterTop: 0, tessellation: 16 }, s)
      : shape === "sphere" ? MeshBuilder.CreateSphere(key, { diameter: 2, segments: 32 }, s)
      : shape === "gem" ? MeshBuilder.CreatePolyhedron(key, { type: 1, size: 1 }, s)
      : MeshBuilder.CreateBox(key, { size: 1 }, s);
    t.material = this.M(mat);
    t.isVisible = false;
    t.receiveShadows = false;
    if (shadow) this.shadows.addShadowCaster(t);
    this.templates.set(key, t);
    return t;
  }

  private inst(shape: Shape, mat: string, parent?: TransformNode, shadow = true): InstancedMesh {
    const m = this.template(shape, mat, shadow).createInstance("i");
    m.isPickable = false;
    if (parent) m.parent = parent;
    return m;
  }

  private piece(parent: TransformNode, shape: Shape, mat: string, pos: [number, number, number], scale: [number, number, number]) {
    const m = this.inst(shape, mat, parent);
    m.position.set(...pos);
    m.scaling.set(...scale);
    return m;
  }

  /* ── environment ── */

  private noiseTexture(name: string, size: number, draw: (ctx: CanvasRenderingContext2D, r: () => number, size: number) => void) {
    const tex = new DynamicTexture(name, size, this.scene, true);
    const ctx = tex.getContext() as CanvasRenderingContext2D;
    draw(ctx, rng(name.length * 91), size);
    tex.update();
    return tex;
  }

  private buildEnvironment() {
    const scene = this.scene;
    const duel = this.world.config.mode === "duel";
    const w = duel ? MAP.duelHalf * 2 : MAP.halfX * 2 + 8;
    const h = duel ? MAP.duelHalf * 2 : MAP.halfZ * 2 + 8;
    const ground = MeshBuilder.CreateGround("ground", { width: w, height: h, subdivisions: 1 }, scene);
    const groundFamily = duel ? "cobble" : "mud";
    const groundMat = new PBRMaterial("ground-material", scene);
    const groundPrefix = groundFamily;
    const groundScale = duel ? 5.5 : 4.4;
    groundMat.albedoTexture = this.imageTexture(`/assets/materials/${groundPrefix}_basecolor.jpg`, groundScale, groundScale, true);
    const groundNormal = this.imageTexture(`/assets/materials/${groundPrefix}_normal.webp`, groundScale, groundScale, false);
    groundMat.bumpTexture = groundNormal;
    groundNormal.level = duel ? 0.68 : 0.46;
    groundMat.metallicTexture = this.imageTexture(`/assets/materials/${groundPrefix}_orm.webp`, groundScale, groundScale, false);
    groundMat.useRoughnessFromMetallicTextureAlpha = false;
    groundMat.useRoughnessFromMetallicTextureGreen = true;
    groundMat.useMetallnessFromMetallicTextureBlue = true;
    groundMat.useAmbientOcclusionFromMetallicTextureRed = true;
    groundMat.metallic = 1;
    groundMat.roughness = 1;
    groundMat.environmentIntensity = duel ? 0.42 : 0.72;
    if (!duel) {
      // A restrained, rough clearcoat catches torchlight on damp earth without
      // turning the entire battlefield into a mirror.
      groundMat.clearCoat.isEnabled = true;
      groundMat.clearCoat.intensity = 0.12;
      groundMat.clearCoat.roughness = 0.48;
    }
    groundMat.maxSimultaneousLights = 5;
    ground.material = groundMat;
    ground.receiveShadows = true;

    const drawStone = (ctx: CanvasRenderingContext2D, r: () => number, size: number) => {
      ctx.fillStyle = "#2a2927";
      ctx.fillRect(0, 0, size, size);
      for (let row = 0; row < 8; row++) {
        for (let col = -1; col < 4; col++) {
          const g = 80 + r() * 45;
          ctx.fillStyle = `rgb(${g},${g - 3},${g - 8})`;
          ctx.fillRect(col * 72 + (row % 2) * 36 + 2, row * 32 + 2, 68, 28);
        }
      }
      for (let i = 0; i < 1400; i++) {
        ctx.fillStyle = `rgba(0,0,0,${r() * 0.3})`;
        ctx.fillRect(r() * size, r() * size, 3, 3);
      }
    };
    const wallMats: Record<string, [number, number, number]> = { stone: [0.95, 0.93, 0.9], crypt: [0.6, 0.72, 0.78], wood: [0.8, 0.55, 0.35] };
    const r = rng(5);
    for (const wall of this.world.walls) {
      if (wall.kind === "tree") {
        const trunk = this.inst("cyl", "wood");
        trunk.position.set(wall.x, wall.h / 2, wall.z);
        trunk.scaling.set(0.24, wall.h, 0.24);
        trunk.freezeWorldMatrix();
        for (let i = 0; i < 5; i++) {
          const c = this.inst(i % 2 ? "sphere" : "cone", "leaf", undefined, false);
          const a = (i / 5) * Math.PI * 2 + r() * 0.35;
          const spread = 0.55 + r() * 0.3;
          c.position.set(wall.x + Math.cos(a) * spread, wall.h * (0.62 + r() * 0.27), wall.z + Math.sin(a) * spread);
          c.scaling.set(0.62 + r() * 0.35, 0.85 + r() * 0.5, 0.62 + r() * 0.35);
          c.rotation.set((r() - 0.5) * 0.3, a, (r() - 0.5) * 0.3);
          c.freezeWorldMatrix();
        }
        for (let i = 0; i < 3; i++) {
          const root = this.inst("taper", "wood", undefined, false);
          const a = (i / 3) * Math.PI * 2;
          root.position.set(wall.x + Math.cos(a) * 0.22, 0.16, wall.z + Math.sin(a) * 0.22);
          root.scaling.set(0.08, 0.5, 0.08);
          root.rotation.z = Math.cos(a) * 0.62;
          root.rotation.x = Math.sin(a) * 0.62;
          root.freezeWorldMatrix();
        }
        continue;
      }
      // texture coordinates follow the real size of every face, so bricks never stretch
      const face = (a: number, b: number) => new Vector4(0, 0, a / 3, b / 3);
      const faceUV = [face(wall.w, wall.h), face(wall.w, wall.h), face(wall.d, wall.h), face(wall.d, wall.h), face(wall.d, wall.w), face(wall.d, wall.w)];
      const box = MeshBuilder.CreateBox("wall", { width: wall.w, height: wall.h, depth: wall.d, faceUV, wrap: true }, scene);
      const key = `wall:${wall.kind}`;
      let m = this.mats.get(key);
      if (!m) {
        m = new PBRMaterial(key, scene);
        m.albedoColor = new Color3(...wallMats[wall.kind]);
        m.maxSimultaneousLights = 5;
        if (wall.kind === "wood") {
          const wood = this.surfaceTexture("wood", false);
          const woodNormal = this.surfaceTexture("wood", true);
          wood.wrapU = wood.wrapV = 1;
          woodNormal.wrapU = woodNormal.wrapV = 1;
          m.albedoTexture = wood;
          m.bumpTexture = woodNormal;
          m.bumpTexture.level = 0.28;
          m.metallic = 0.02;
          m.roughness = 0.82;
        } else {
          const prefix = "stonewall";
          m.albedoTexture = this.imageTexture(`/assets/materials/${prefix}_basecolor.jpg`, 1, 1, true);
          const stoneNormal = this.imageTexture(`/assets/materials/${prefix}_normal.webp`, 1, 1, false);
          m.bumpTexture = stoneNormal;
          stoneNormal.level = 0.72;
          m.metallicTexture = this.imageTexture(`/assets/materials/${prefix}_orm.webp`, 1, 1, false);
          m.useRoughnessFromMetallicTextureAlpha = false;
          m.useRoughnessFromMetallicTextureGreen = true;
          m.useMetallnessFromMetallicTextureBlue = true;
          m.useAmbientOcclusionFromMetallicTextureRed = true;
          m.metallic = 1;
          m.roughness = 1;
          m.environmentIntensity = 0.28;
        }
        this.mats.set(key, m);
      }
      box.material = m;
      box.position.set(wall.x, wall.h / 2, wall.z);
      box.receiveShadows = true;
      this.shadows.addShadowCaster(box);
      box.freezeWorldMatrix();
      if (wall.kind === "wood" && wall.h > 2) {
        const roof = MeshBuilder.CreateCylinder("roof", { height: wall.w + 0.8, diameter: wall.d * 1.45, tessellation: 3 }, scene);
        roof.material = this.M("roof");
        roof.rotation.z = Math.PI / 2;
        roof.rotation.x = -Math.PI / 2;
        roof.position.set(wall.x, wall.h + wall.d * 0.34, wall.z);
        roof.scaling.z = 0.9;
      } else if (wall.kind === "stone") {
        // crumbling battlements
        const horizontal = wall.w > wall.d;
        const span = horizontal ? wall.w : wall.d;
        for (let s = -span / 2 + 0.5; s < span / 2; s += 1.6) {
          if (r() < 0.3) continue;
          const b = this.inst("box", "under");
          b.position.set(wall.x + (horizontal ? s : 0), wall.h + 0.25, wall.z + (horizontal ? 0 : s));
          b.scaling.set(0.8, 0.5 + r() * 0.3, 0.8);
          b.freezeWorldMatrix();
        }
      }
    }

    // rubble and graves
    for (let i = 0; i < (duel ? 50 : 340); i++) {
      const x = (r() - 0.5) * (w - 4);
      const z = (r() - 0.5) * (h - 4);
      const grave = !duel && r() < 0.12;
      const m = this.inst(grave ? "box" : "gem", "stone", undefined, grave);
      const s = 0.08 + r() * 0.25;
      m.position.set(x, grave ? 0.3 : s * 0.3, z);
      if (grave) m.scaling.set(0.45, 0.8 + r() * 0.4, 0.14);
      else m.scaling.set(s * (1.1 + r() * 0.6), s * (0.65 + r() * 0.5), s * (0.9 + r() * 0.7));
      m.rotation.set(grave ? (r() - 0.5) * 0.3 : r() * 0.7, r() * 6, grave ? (r() - 0.5) * 0.3 : r() * 0.7);
      m.freezeWorldMatrix();
    }

    const torches: [number, number][] = duel
      ? [[-12, -12], [12, -12], [-12, 12], [12, 12], [0, 12], [0, -12]]
      : [[-43, 4.5], [-43, -4.5], [43, 4.5], [43, -4.5], [-5, 5], [5, -5], [-5, -5], [5, 5], [-8, -28], [8, -28], [0, -39], [-14, -10], [-21, -13], [18, 10], [8, 35], [-50, 12], [50, 12]];
    for (const [x, z] of torches) {
      const pole = this.inst("cyl", "wood");
      pole.position.set(x, 0.8, z);
      pole.scaling.set(0.08, 1.6, 0.08);
      const bowl = this.inst("taper", "bronze");
      bowl.position.set(x, 1.65, z);
      bowl.scaling.set(0.18, 0.18, 0.18);
      const flame = this.inst("cone", "ember", undefined, false);
      flame.position.set(x, 1.98, z);
      flame.scaling.set(0.13, 0.48, 0.13);
      this.torchSpots.push(new Vector3(x, 2.1, z));
    }

    if (!duel) {
      const water = MeshBuilder.CreateGround("water", { width: WATER.w, height: WATER.d }, scene);
      water.position.set(WATER.x, 0.09, WATER.z);
      water.material = this.mat("water", [0.05, 0.14, 0.16], { spec: 0.9, power: 90, alpha: 0.62 });
    }

    for (const s of this.world.shrines) {
      const mat = this.mat("shrine" + s.id, [0.3, 0.3, 0.3], { emissive: [0.5, 0.45, 0.35] });
      const base = MeshBuilder.CreateCylinder("base", { height: 0.3, diameter: 2.4, tessellation: 8 }, scene);
      base.material = this.M("under");
      base.position.set(s.pos.x, 0.15, s.pos.z);
      const crystalT = MeshBuilder.CreatePolyhedron("crystalT" + s.id, { type: 1, size: 1 }, scene);
      crystalT.material = mat;
      crystalT.isVisible = false;
      const crystal = crystalT.createInstance("c");
      crystal.position.set(s.pos.x, 2.4, s.pos.z);
      crystal.scaling.set(0.35, 0.65, 0.35);
      const ring = MeshBuilder.CreateTorus("ring", { diameter: 8, thickness: 0.09, tessellation: 48 }, scene);
      ring.material = mat;
      ring.position.set(s.pos.x, 0.06, s.pos.z);
      for (let i = 0; i < 5; i++) {
        const a = (i / 5) * Math.PI * 2;
        const p = this.inst("box", "under");
        p.position.set(s.pos.x + Math.cos(a) * 4.6, 0.9, s.pos.z + Math.sin(a) * 4.6);
        p.scaling.set(0.35, 1.8, 0.25);
        p.rotation.y = -a;
      }
      this.shrineViews.push({ crystal, ring, mat });
    }
    for (const rl of this.world.relics) {
      const ped = this.inst("taper", "under");
      ped.position.set(rl.pos.x, 0.5, rl.pos.z);
      ped.scaling.set(0.7, 1, 0.7);
      const crystal = this.inst("gem", rl.team === 0 ? "ember" : "rift", undefined, false);
      crystal.position.set(rl.pos.x, 1.8, rl.pos.z);
      const barrier = MeshBuilder.CreateSphere("barrier", { diameter: 4.2, segments: 16 }, scene);
      barrier.material = this.mat("barrier" + rl.team, rl.team === 0 ? [0.5, 0.15, 0.05] : [0.05, 0.2, 0.5], { emissive: rl.team === 0 ? [0.5, 0.15, 0.03] : [0.05, 0.22, 0.6], alpha: 0.2 });
      barrier.position.set(rl.pos.x, 1.2, rl.pos.z);
      this.relicViews.push({ crystal, barrier });
    }
    for (const forge of this.world.forges) {
      const anvil = this.inst("box", "plate");
      anvil.position.set(forge.x, 0.75, forge.z);
      anvil.scaling.set(0.9, 0.25, 0.35);
      const stump = this.inst("cyl", "wood");
      stump.position.set(forge.x, 0.32, forge.z);
      stump.scaling.set(0.3, 0.64, 0.3);
      const coals = this.inst("box", "ember", undefined, false);
      coals.position.set(forge.x + 1.1, 0.5, forge.z);
      coals.scaling.set(0.6, 0.12, 0.6);
      const furnace = this.inst("box", "under");
      furnace.position.set(forge.x + 1.1, 0.22, forge.z);
      furnace.scaling.set(0.9, 0.45, 0.9);
    }
    const sky = this.inst("sphere", "spark", undefined, false);
    sky.position.set(60, 55, 80);
    sky.scaling.setAll(3.5);
    sky.applyFog = false;
  }

  /* ── fighters ── */

  private createCape(materialName: string): Mesh {
    // A low-cost tapered cloth surface with authored folds. The silhouette and
    // gentle transform animation read much more like a hanging mantle than a sphere.
    const mesh = new Mesh("cloth-mantle", this.scene);
    const rows = 12, cols = 10;
    const positions: number[] = [];
    const uvs: number[] = [];
    const indices: number[] = [];
    for (let row = 0; row <= rows; row++) {
      const t = row / rows;
      const width = 0.27 + t * 0.23 + Math.sin(t * Math.PI) * 0.035;
      for (let col = 0; col <= cols; col++) {
        const u = col / cols;
        const centered = u - 0.5;
        const fold = Math.sin(u * Math.PI * 5 + t * 5.2) * 0.014 * (0.2 + t);
        const edgeCurl = Math.pow(Math.abs(centered) * 2, 2) * 0.045 * t;
        positions.push(
          centered * width,
          0.16 - t * 0.92,
          -0.018 - t * 0.105 + fold + edgeCurl,
        );
        uvs.push(u, t);
      }
    }
    for (let row = 0; row < rows; row++) {
      for (let col = 0; col < cols; col++) {
        const a = row * (cols + 1) + col;
        const b = a + 1;
        const c = a + cols + 1;
        const d = c + 1;
        // Face points toward local -Z: away from the wearer's back.
        indices.push(a, b, c, b, d, c);
      }
    }
    const normals: number[] = [];
    VertexData.ComputeNormals(positions, indices, normals);
    const data = new VertexData();
    data.positions = positions;
    data.indices = indices;
    data.normals = normals;
    data.uvs = uvs;
    data.applyToMesh(mesh, true);
    const material = this.M(materialName);
    material.backFaceCulling = false;
    material.twoSidedLighting = true;
    mesh.material = material;
    mesh.isPickable = false;
    mesh.receiveShadows = true;
    this.shadows.addShadowCaster(mesh);
    return mesh;
  }

  private buildView(f: Fighter): FighterView {
    const hound = f.kind === "hound";
    const s = f.scale;
    const team = "team" + f.team;
    const garment = f.kind === "graveknight" ? "darkcloth" : f.heroId === "pyro" ? "ashen" : f.heroId === "witness" ? "darkcloth" : f.heroId === "hunter" ? "leather" : "cloth";
    const body = hound ? "fur" : f.kind === "hollow" || f.kind === "graveknight" ? "hollow" : f.kind === "bell" ? "under" : f.isDouble ? "rift" : "skin";
    const radii: [number, number, number][] = hound
      ? [[0, 1, 0.22], [1, 2, 0.16], [4, 5, 0.078], [5, 6, 0.06], [7, 8, 0.078], [8, 9, 0.06], [10, 11, 0.105], [11, 12, 0.07], [13, 14, 0.105], [14, 15, 0.07], [2, 3, 0.12]]
      : [[0, 1, 0.205], [1, 2, 0.145], [4, 5, 0.078], [5, 6, 0.06], [7, 8, 0.078], [8, 9, 0.06], [10, 11, 0.105], [11, 12, 0.082], [13, 14, 0.105], [14, 15, 0.082], [4, 7, 0.075], [10, 13, 0.12], [2, 3, 0.06]];
    const bones = radii.map(([a, b, r]) => ({ m: this.inst("capsule", body), a, b, r: r * s }));
    const head = this.inst("sphere", hound ? "fur" : f.kind === "hollow" || f.kind === "graveknight" ? "hollow" : f.isDouble ? "rift" : "skin");
    const joints: InstancedMesh[] = [];
    for (let i = 0; i < 9; i++) joints.push(this.inst("sphere", body));
    const extras: InstancedMesh[] = [];
    if (hound) {
      for (let i = 0; i < 2; i++) extras.push(this.inst("sphere", "ember", undefined, false));
      extras.push(this.inst("cone", "fur"), this.inst("cone", "fur"), this.inst("cyl", "fur"));
    } else {
      // Soft anatomical volumes and layered cloth replace the old rectangular mannequin pieces.
      extras.push(this.inst("sphere", garment), this.inst("sphere", garment), this.inst("cyl", "leather"), this.inst("sphere", "leather"), this.inst("sphere", "leather"));
      extras.push(this.inst("sphere", f.armor.torso?.id === "breastplate" ? "plate" : garment));
      extras.push(this.inst("sphere", f.armor.arms?.id === "vambraces" ? "plate" : "leather"));
      extras.push(this.inst("sphere", f.armor.arms?.id === "vambraces" ? "plate" : "leather"));
      const eyeMat = f.isDouble ? "rift" : f.kind === "hollow" ? "ember" : "dark";
      extras.push(this.inst("sphere", eyeMat), this.inst("sphere", eyeMat), this.inst("cone", "skin"));
      extras.push(this.inst("sphere", team));
      extras.push(this.inst("sphere", f.heroId === "witness" ? "rift" : garment));
      // Additional fitted pieces create a layered silhouette instead of a smooth mannequin.
      extras.push(this.inst("sphere", garment));                         // 13 pelvis wrap
      extras.push(this.inst("box", garment), this.inst("box", garment)); // 14–15 split tassets
      extras.push(this.inst("sphere", f.armor.legs?.id === "greaves" ? "plate" : "leather"), this.inst("sphere", f.armor.legs?.id === "greaves" ? "plate" : "leather")); // 16–17 knees
      extras.push(this.inst("taper", f.armor.legs?.id === "greaves" ? "plate" : garment), this.inst("taper", f.armor.legs?.id === "greaves" ? "plate" : garment)); // 18–19 shins
      extras.push(this.inst("taper", f.armor.arms?.id === "vambraces" ? "plate" : "leather"), this.inst("taper", f.armor.arms?.id === "vambraces" ? "plate" : "leather")); // 20–21 forearms
      extras.push(this.inst("sphere", "bronze"), this.inst("sphere", "bronze")); // 22–23 elbow rivets
      extras.push(this.inst("box", "leather"), this.inst("box", "leather")); // 24–25 belt pouches
      extras.push(this.inst("gem", f.heroId === "witness" ? "rift" : team, undefined, false)); // 26 insignia
      extras.push(this.inst("sphere", f.heroId === "hunter" ? "leather" : garment)); // 27 back mantle
      extras.push(this.inst("box", "dark"), this.inst("box", "dark")); // 28–29 face detail
      extras.push(this.inst("cyl", "bronze"));                         // 30 gorget rim
      extras.push(this.inst("box", "bronze"), this.inst("box", "bronze")); // 31–32 chest rivets
      extras.push(this.inst("sphere", "leather"), this.inst("sphere", "leather")); // 33–34 shoulder straps
      extras.push(this.inst("cyl", "bronze"), this.inst("cyl", "bronze")); // 35–36 vambrace rings
      extras.push(this.inst("box", "bronze"));                         // 37 belt buckle
      extras.push(this.inst("sphere", "dark"));                         // 38 throat shadow
    }
    const cape = hound ? null : this.createCape(garment);
    const graveDetails: InstancedMesh[] = [];
    if (f.kind === "graveknight") {
      // A unique broken coronet and outward shoulder spikes distinguish this elite from a scaled hollow.
      graveDetails.push(this.inst("cone", "bronze", undefined, false));
      graveDetails.push(this.inst("cone", "bronze", undefined, false));
      graveDetails.push(this.inst("cone", "rust", undefined, false));
      graveDetails.push(this.inst("cone", "plate", undefined, false));
      graveDetails.push(this.inst("cone", "plate", undefined, false));
    }
    const marker = f.kind === "hero" ? this.inst("gem", team, undefined, false) : null;
    return {
      bones, armor: [], head, helm: new TransformNode("helm", this.scene), helmId: "", extras, joints, graveDetails, cape,
      weapon: new TransformNode("weapon", this.scene), weaponKey: "", shield: null, marker,
      flame: this.inst("cone", "ember", undefined, false), trailT: 0,
    };
  }

  private disposeView(view: FighterView) {
    if (view.rig) {
      view.rig.root.dispose(false, false);
      view.rig.skeleton.dispose();
      view.rig = undefined;
    }
    // A successful GLB load already disposed the procedural fallback. Avoid
    // disposing the same instances twice when a fighter leaves the world.
    if (!view.fallbackDisposed) {
      for (const b of [...view.bones, ...view.armor]) b.m.dispose();
      for (const m of [...view.extras, ...view.joints, ...view.graveDetails, view.head]) m.dispose();
      view.cape?.dispose();
      view.helm.dispose();
    }
    view.flame.dispose();
    view.marker?.dispose();
    view.weapon.dispose();
    view.shield?.dispose();
  }

  private buildArmor(view: FighterView, f: Fighter) {
    const sig = Object.values(f.armor).map((p) => p?.id ?? "-").join(",");
    if (view.helmId === sig) return;
    view.helmId = sig;
    for (const a of view.armor) a.m.dispose();
    view.armor = [];
    view.helm.dispose();
    view.helm = new TransformNode("helm", this.scene);
    const s = f.scale;
    const matOf = (zone: Zone): Material | null => (f.armor[zone] ? ARMOR[f.armor[zone]!.id].material : null);
    const cover = (zone: Zone, a: number, b: number, r: number, from = 0, to = 1, shape: Shape = "cyl") => {
      const mat = matOf(zone);
      if (mat) view.armor.push({ m: this.inst(shape, mat), a, b, r: r * s, zone, from, to, mat });
    };
    cover("torso", 0, 1, 0.175, 0, 1.05, "taper");
    cover("torso", 1, 2, 0.165, -0.05, 0.55, "taper");
    cover("torso", 4, 7, 0.093, 0, 1);
    if (matOf("torso") === "plate") {
      cover("torso", 4, 5, 0.092, -0.05, 0.3);
      cover("torso", 7, 8, 0.092, -0.05, 0.3);
      cover("torso", 0, 10, 0.12, 0, 0.6);
      cover("torso", 0, 13, 0.12, 0, 0.6);
    }
    cover("arms", 5, 6, 0.063, 0.1, 0.75);
    cover("arms", 8, 9, 0.063, 0.1, 0.75);
    if (matOf("arms") === "plate") {
      cover("arms", 4, 5, 0.075, 0.25, 0.85);
      cover("arms", 7, 8, 0.075, 0.25, 0.85);
    }
    cover("hands", 5, 6, 0.06, 0.8, 1.1);
    cover("hands", 8, 9, 0.06, 0.8, 1.1);
    cover("legs", 11, 12, 0.082, 0.02, 0.9);
    cover("legs", 14, 15, 0.082, 0.02, 0.9);
    cover("legs", 10, 11, 0.1, 0.3, 0.92);
    cover("legs", 13, 14, 0.1, 0.3, 0.92);

    const head = f.armor.head?.id;
    const h = view.helm;
    h.scaling.setAll(s);
    if (head === "kettle") {
      // Rounded skull, rolled brim, nasal strip and hand-set rivets.
      this.piece(h, "sphere", "plate", [0, 0.075, -0.012], [0.142, 0.105, 0.15]);
      this.piece(h, "cyl", "plate", [0, 0.045, 0], [0.235, 0.024, 0.235]);
      this.piece(h, "cyl", "bronze", [0, 0.057, 0], [0.238, 0.008, 0.238]);
      this.piece(h, "box", "bronze", [0, -0.035, 0.13], [0.018, 0.13, 0.025]);
      for (const x of [-0.105, -0.035, 0.035, 0.105]) {
        this.piece(h, "sphere", "bronze", [x, 0.047, 0.12], [0.012, 0.012, 0.008]);
      }
    } else if (head === "greathelm") {
      // Faceted visor helmet with cheek lames, brow rim, breathing slots and rivets.
      this.piece(h, "sphere", "plate", [0, 0.105, 0], [0.145, 0.12, 0.14]);
      this.piece(h, "cyl", "plate", [0, -0.015, 0], [0.142, 0.22, 0.142]);
      this.piece(h, "box", "plate", [0, -0.045, 0.119], [0.19, 0.115, 0.055]);
      this.piece(h, "box", "dark", [0, 0.035, 0.151], [0.18, 0.018, 0.012]);
      this.piece(h, "box", "bronze", [0, -0.02, 0.153], [0.018, 0.18, 0.014]);
      this.piece(h, "box", "steel", [0, -0.105, 0.115], [0.12, 0.06, 0.025]);
      for (const x of [-0.055, -0.028, 0, 0.028, 0.055]) {
        this.piece(h, "box", "dark", [x, -0.073, 0.151], [0.007, 0.027, 0.006]);
      }
      for (const x of [-0.083, 0.083]) {
        this.piece(h, "sphere", "bronze", [x, 0.015, 0.134], [0.013, 0.013, 0.009]);
        this.piece(h, "box", "plate", [x, -0.11, 0.075], [0.06, 0.075, 0.055]);
      }
    } else if (head === "hood") {
      const hoodMat = f.kind === "hero" ? "team" + f.team : "cloth";
      this.piece(h, "sphere", hoodMat, [0, 0.025, -0.035], [0.145, 0.155, 0.145]);
      this.piece(h, "cone", hoodMat, [0, -0.11, -0.02], [0.2, 0.16, 0.17]);
      this.piece(h, "sphere", "dark", [0, -0.018, 0.093], [0.105, 0.102, 0.064]);
      this.piece(h, "cyl", "leather", [0, -0.102, 0.055], [0.17, 0.018, 0.17]);
    }
  }

  private buildWeapon(view: FighterView, f: Fighter) {
    const L = weaponLength(f) / f.scale;
    const key = hasWeapon(f) ? `${f.weapon.id}:${L.toFixed(2)}:${f.weapon.broken}` : "";
    if (view.weaponKey === key) return;
    view.weaponKey = key;
    view.weapon.dispose();
    view.weapon = this.weaponModel(f.weapon.id, L, f.weapon.broken);
    view.weapon.scaling.setAll(f.scale);
  }

  private weaponModel(id: string, L: number, broken = false) {
    const n = new TransformNode("w", this.scene);
    if (!id || !WEAPONS[id] || id === "fangs") return n;
    const P = (shape: Shape, mat: string, y: number, sx: number, sy: number, sz: number, x = 0) => this.piece(n, shape, mat, [x, y, 0], [sx, sy, sz]);
    if (id === "longsword" || id === "arming" || id === "rusty" || id === "dagger") {
      const metal = id === "rusty" ? "rust" : "steel";
      const bw = id === "dagger" ? 0.035 : 0.058;
      P("cyl", "leather", -0.05, 0.022, id === "longsword" ? 0.3 : 0.16, 0.022);
      // Thin grip collars and raised leather wraps make the hand position readable.
      P("cyl", "bronze", -0.08, 0.027, 0.035, 0.027);
      P("cyl", "bronze", 0.015, 0.027, 0.025, 0.027);
      for (let wrap = 0; wrap < 6; wrap++) {
        const band = P("cyl", wrap % 2 ? "leather" : "dark", -0.165 + wrap * 0.043, 0.024, 0.008, 0.024);
        band.rotation.y = (wrap % 2) * 0.18;
      }
      P("sphere", "bronze", id === "longsword" ? -0.22 : -0.15, 0.038, 0.038, 0.038);
      P("box", "bronze", 0.11, id === "dagger" ? 0.1 : 0.27, 0.035, 0.045);
      P("sphere", "bronze", 0.11, 0.034, 0.024, 0.032);
      P("sphere", metal, 0.18, 0.012, 0.012, 0.01);
      const blade = L - 0.12;
      // Faceted, distally tapered steel blade with a recessed fuller and two bright bevels.
      const bladeCore = P("blade", metal, 0.12 + blade * 0.45, bw * 0.62, blade * 0.9, 0.014);
      bladeCore.rotation.z = Math.PI;
      bladeCore.rotation.y = Math.PI / 4;
      const fuller = P("box", "dark", 0.12 + blade * 0.43, 0.006, blade * 0.58, 0.003);
      fuller.position.z = 0.012;
      if (!broken) {
        const edgeA = P("box", "steel", 0.12 + blade * 0.43, 0.0035, blade * 0.78, 0.006, -bw * 0.52);
        const edgeB = P("box", "steel", 0.12 + blade * 0.43, 0.0035, blade * 0.78, 0.006, bw * 0.52);
        edgeA.position.z = edgeB.position.z = 0.006;
        const tip = P("cone", metal, 0.12 + blade * 0.94, bw * 0.48, blade * 0.14, 0.015);
        tip.scaling.x = bw * 0.48;
      }
    } else if (id === "axe" || id === "halberd") {
      P("cyl", "wood", L * 0.4, 0.027, L * 1.15, 0.027);
      for (let i = 0; i < 4; i++) P("cyl", "bronze", L * (0.1 + i * 0.075), 0.03, 0.025, 0.03);
      P("cone", "steel", -L * 0.16, 0.045, 0.16, 0.045).rotation.x = Math.PI;
      if (!broken) {
        P("box", "steel", L * 0.84, 0.21, 0.23, 0.028, 0.11);
        P("box", "bronze", L * 0.84, 0.035, 0.25, 0.035, 0.11);
        P("box", "steel", L * 0.74, 0.09, 0.14, 0.022, 0.16);
        if (id === "halberd") {
          P("cone", "steel", L * 1.08, 0.035, 0.3, 0.018);
          P("box", "steel", L * 0.86, 0.12, 0.06, 0.02, -0.08);
          P("cone", "steel", L * 0.9, 0.04, 0.2, 0.025, 0.17).rotation.z = Math.PI / 2;
        }
      }
    } else if (id === "mace") {
      P("cyl", "wood", L * 0.4, 0.026, L * 0.95, 0.026);
      if (!broken) {
        P("gem", "plate", L * 0.88, 0.09, 0.11, 0.09);
        for (let i = 0; i < 6; i++) {
          const fl = P("box", "steel", L * 0.86, 0.2, 0.13, 0.018);
          fl.rotation.y = (i / 6) * Math.PI;
        }
      }
    } else if (id === "spear") {
      P("cyl", "wood", L * 0.38, 0.022, L * 1.2, 0.022);
      if (!broken) {
        P("cone", "steel", L * 1.06, 0.055, 0.3, 0.018);
        P("cyl", "bronze", L * 0.96, 0.03, 0.06, 0.03);
      }
    } else if (id === "bell") {
      for (let i = 0; i < 9; i++) P("sphere", "plate", (i / 9) * L * 0.72, 0.035, 0.06, 0.035);
      P("cyl", "wood", 0, 0.04, 0.45, 0.04);
      P("taper", "bronze", L * 0.86, 0.22, 0.42, 0.22).rotation.x = Math.PI;
      P("sphere", "bronze", L * 0.72, 0.17, 0.11, 0.17);
    }
    return n;
  }

  private shieldModel(f: Fighter) {
    const n = new TransformNode("shield", this.scene);
    const team = f.kind === "hero" ? "team" + f.team : "rust";
    this.piece(n, "cyl", "wood", [0, 0, 0], [0.36, 0.045, 0.36]);
    this.piece(n, "cyl", team, [0, 0.026, 0], [0.3, 0.012, 0.3]);
    this.piece(n, "box", "bronze", [0, 0.038, 0], [0.55, 0.012, 0.045]);
    this.piece(n, "sphere", "plate", [0, 0.04, 0], [0.085, 0.05, 0.085]);
    const crack = this.piece(n, "box", "dark", [0.05, 0.047, 0.04], [0.035, 0.006, 0.52]);
    crack.rotation.y = 0.5;
    const crack2 = this.piece(n, "box", "dark", [-0.1, 0.047, -0.07], [0.025, 0.006, 0.34]);
    crack2.rotation.y = -0.9;
    n.metadata = [crack, crack2];
    return n;
  }

  private placeBone(m: InstancedMesh, a: V3, b: V3, r: number) {
    const d = sub(b, a);
    const length = Math.max(0.01, Math.hypot(d.x, d.y, d.z));
    m.position.set((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
    // CreateCapsule has a 4-unit axial length and 1-unit radial profile.
    // This keeps rounded anatomical ends proportional to each actual limb segment.
    m.scaling.set(r, length / 4, r);
    orient(m, d);
  }

  private placeSegment(m: InstancedMesh, a: V3, b: V3, r: number) {
    const d = sub(b, a);
    const l = Math.max(0.01, Math.hypot(d.x, d.y, d.z));
    m.position.set((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
    m.scaling.set(r, l, r);
    orient(m, d);
  }

  private characterAsset(f: Fighter): string | null {
    if (f.kind === "hound") return null;
    if (f.kind === "graveknight") return "graveknight";
    if (f.kind === "bell") return "graveknight";
    if (f.kind === "hollow") return "hollow";
    if (f.heroId === "pyro") return "pyro";
    if (f.heroId === "hunter") return "hunter";
    if (f.heroId === "witness") return "witness";
    return "knight";
  }

  private loadCharacterContainer(asset: string): Promise<AssetContainer> {
    let pending = this.characterAssetLoads.get(asset);
    if (!pending) {
      pending = SceneLoader.LoadAssetContainerAsync("/assets/characters/", `${asset}.glb`, this.scene);
      this.characterAssetLoads.set(asset, pending);
      pending.catch(() => this.characterAssetLoads.delete(asset));
    }
    return pending;
  }

  private disposeFallback(view: FighterView) {
    if (view.fallbackDisposed) return;
    for (const part of [...view.bones, ...view.armor]) part.m.dispose();
    view.bones = [];
    view.armor = [];
    for (const mesh of [...view.extras, ...view.joints, ...view.graveDetails]) mesh.dispose();
    view.extras = [];
    view.joints = [];
    view.graveDetails = [];
    view.head.dispose();
    view.helm.dispose();
    view.cape?.dispose();
    view.cape = null;
    view.fallbackDisposed = true;
  }

  private async beginRigLoad(view: FighterView, f: Fighter) {
    const asset = this.characterAsset(f);
    if (!asset || view.rigLoading || view.rig || view.rigFailed) return;
    view.rigLoading = true;
    let entries: ReturnType<AssetContainer["instantiateModelsToScene"]> | null = null;
    let root: TransformNode | null = null;
    try {
      const container = await this.loadCharacterContainer(asset);
      // The same GLB is parsed only once per scene; instances get independent skeletons
      // while sharing immutable geometry, materials and GPU texture resources.
      entries = container.instantiateModelsToScene(undefined, false);
      const importedTopNodes = entries.rootNodes;
      if (!importedTopNodes.length || !entries.skeletons.length) throw new Error(`Character asset ${asset} has no scene root or skin.`);
      // A combatant may have despawned while the GLB was loading.
      if (!this.views.has(f.id) || this.views.get(f.id) !== view) {
        entries.dispose();
        return;
      }
      root = new TransformNode(`character-instance-${f.id}`, this.scene);
      for (const node of importedTopNodes) node.parent = root;
      const importedTransforms = root.getChildTransformNodes(true);
      const skeletonRoot = importedTransforms.find((node) => node.name === "SkeletonRoot")
        ?? importedTransforms.find((node) => node.name === "CharacterRoot")
        ?? importedTopNodes[0] as TransformNode;
      const skeleton = entries.skeletons[0];
      const meshes = root.getChildMeshes(false).filter((mesh): mesh is Mesh => mesh instanceof Mesh && mesh.getTotalVertices() > 0);
      const boneMap = new Map<string, Bone>();
      for (const bone of skeleton.bones) boneMap.set(bone.name, bone);
      const required = ["pelvis", "spine", "chest", "neck", "head", "shoulder.L", "forearm.L", "shoulder.R", "forearm.R", "thigh.L", "calf.L", "thigh.R", "calf.R"];
      const missing = required.filter((name) => !boneMap.has(name));
      if (missing.length) throw new Error(`Character rig is missing bones: ${missing.join(", ")}`);
      const meshByName = new Map<string, Mesh>();
      const shadowMeshes = new Set([
        "Body_Torso", "Body_Head", "Body_Thigh_L", "Body_Thigh_R", "Body_Calf_L", "Body_Calf_R",
        "Armor_Cuirass", "Armor_Helmet_Shell", "Armor_Leg_L", "Armor_Leg_R", "Cloth_Physics_Cape",
      ]);
      for (const mesh of meshes) {
        meshByName.set(mesh.name, mesh);
        mesh.isPickable = false;
        mesh.receiveShadows = shadowMeshes.has(mesh.name);
        if (shadowMeshes.has(mesh.name)) this.shadows.addShadowCaster(mesh);
      }
      view.rig = { root, skeletonRoot, skeleton, bones: boneMap, meshes, springs: new Map(), meshByName, visibilitySignature: "" };
      this.updateRigArmorVisibility(view.rig, f);
      this.disposeFallback(view);
      root = null;
      entries = null;
    } catch (error) {
      // Dispose both wrappers and cloned import entries if failure occurs midway.
      // Remember the failure so a broken asset does not trigger a request every frame.
      entries?.dispose();
      root?.dispose(false, false);
      view.rigFailed = true;
      console.warn(`[Ashes and Iron] Could not load ${asset} character asset; using fallback mesh.`, error);
    } finally {
      view.rigLoading = false;
    }
  }


  private updateRigArmorVisibility(rig: RiggedCharacter, f: Fighter) {
    const torso = f.armor.torso?.id ?? "";
    const head = f.armor.head?.id ?? "";
    const arms = f.armor.arms?.id ?? "";
    const hands = f.armor.hands?.id ?? "";
    const legs = f.armor.legs?.id ?? "";
    const severed = [
      f.parts[4].free !== f.parts[5].free || f.injuries.lArm.severed,
      f.parts[7].free !== f.parts[8].free || f.injuries.rArm.severed,
      f.parts[10].free !== f.parts[11].free || f.injuries.lLeg.severed,
      f.parts[13].free !== f.parts[14].free || f.injuries.rLeg.severed,
      f.parts[2].free !== f.parts[3].free || f.injuries.head.severed,
    ];
    const signature = `${torso}|${head}|${arms}|${hands}|${legs}|${severed.map(Number).join("")}`;
    if (rig.visibilitySignature === signature) return;
    rig.visibilitySignature = signature;

    const visible: Record<string, boolean> = {
      Armor_Cuirass: torso === "breastplate",
      Armor_Gorget: torso === "breastplate",
      Mail_Underlayer: torso === "mail" || torso === "breastplate",
      Armor_Pauldron_L: torso === "breastplate" || f.kind === "graveknight",
      Armor_Pauldron_R: torso === "breastplate" || f.kind === "graveknight",
      Leather_Pauldron_L: !!torso && torso !== "breastplate",
      Leather_Pauldron_R: !!torso && torso !== "breastplate",
      Armor_Vambrace_L: arms === "vambraces",
      Armor_Vambrace_R: arms === "vambraces",
      Leather_Bracer_L: arms === "bracers",
      Leather_Bracer_R: arms === "bracers",
      Armor_Gauntlet_L: hands === "gauntlets",
      Armor_Gauntlet_R: hands === "gauntlets",
      Leather_Glove_L: hands === "gloves",
      Leather_Glove_R: hands === "gloves",
      Armor_Leg_L: legs === "greaves",
      Armor_Leg_R: legs === "greaves",
      Mail_Chausses_L: legs === "chausses",
      Mail_Chausses_R: legs === "chausses",
      Armor_Helmet_Shell: head === "kettle" || head === "greathelm",
      Armor_Helmet_Visor: head === "kettle" || head === "greathelm",
      Cloth_Hood: head === "hood",
      Hunter_Leather_Cap: head === "hood" && f.heroId === "hunter",
      Cloth_Physics_Cape: f.kind !== "hound",
    };
    for (const mesh of rig.meshes) {
      const key = mesh.name.replace(/\.\d+$/, "");
      let enabled = key in visible ? visible[key] : true;
      if (severed[0] && /^(Body_(UpperArm|Forearm|Hand)_L|Armor_Pauldron_L|Leather_Pauldron_L|Armor_Vambrace_L|Leather_Bracer_L|Armor_Gauntlet_L|Leather_Glove_L|Cloth_Sleeve_L)$/.test(key)) enabled = false;
      if (severed[1] && /^(Body_(UpperArm|Forearm|Hand)_R|Armor_Pauldron_R|Leather_Pauldron_R|Armor_Vambrace_R|Leather_Bracer_R|Armor_Gauntlet_R|Leather_Glove_R|Cloth_Sleeve_R)$/.test(key)) enabled = false;
      if (severed[2] && /^(Body_(Thigh|Calf|Foot)_L|Armor_Leg_L|Mail_Chausses_L|Cloth_LegWrap_L)$/.test(key)) enabled = false;
      if (severed[3] && /^(Body_(Thigh|Calf|Foot)_R|Armor_Leg_R|Mail_Chausses_R|Cloth_LegWrap_R)$/.test(key)) enabled = false;
      if (severed[4] && (key === "Body_Head" || key === "Face_Details" || key.startsWith("Armor_Helmet") || key === "Cloth_Hood" || key === "Hunter_Leather_Cap")) enabled = false;
      mesh.setEnabled(enabled);
    }
  }

  private rigLocalPoint(f: Fighter, point: V3): Vector3 {
    // CharacterRoot supplies position, yaw and scale; everything else in the
    // physical point (including torso lean and ragdoll offsets) stays in the skin.
    const local = rotY(sub(point, f.pos), -f.yaw);
    const invScale = 1 / Math.max(0.001, f.scale);
    return new Vector3(local.x * invScale, local.y * invScale, local.z * invScale);
  }

  private setRigBone(rig: RiggedCharacter, name: string, a: Vector3, b?: Vector3, anchorAtStart = false) {
    const bone = rig.bones.get(name);
    if (!bone) return;
    const position = b ? (anchorAtStart ? a : Vector3.Lerp(a, b, 0.5)) : a;
    const dir = b ? b.subtract(a) : Vector3.Up();
    if (dir.lengthSquared() < 1e-7) dir.copyFrom(UP);
    dir.normalize();
    const rotation = new Quaternion();
    Quaternion.FromUnitVectorsToRef(UP, dir, rotation);
    bone.setPosition(position);
    bone.setRotationQuaternion(rotation);
  }

  private setSpringBone(rig: RiggedCharacter, name: string, target: Vector3, targetRotation: Quaternion, dt: number, stiffness: number, damping: number) {
    const bone = rig.bones.get(name);
    if (!bone) return;
    let spring = rig.springs.get(name);
    if (!spring) {
      spring = { position: target.clone(), velocity: Vector3.Zero(), rotation: targetRotation.clone(), stiffness, damping };
      rig.springs.set(name, spring);
    }
    spring.stiffness = stiffness;
    spring.damping = damping;
    const safeDt = Math.min(dt, 1 / 30);
    const delta = target.subtract(spring.position);
    spring.velocity.addInPlace(delta.scale(stiffness * safeDt));
    spring.velocity.scaleInPlace(Math.exp(-damping * safeDt));
    spring.position.addInPlace(spring.velocity.scale(safeDt));
    spring.rotation = Quaternion.Slerp(spring.rotation, targetRotation, 1 - Math.exp(-Math.sqrt(stiffness) * safeDt));
    bone.setPosition(spring.position);
    bone.setRotationQuaternion(spring.rotation);
  }

  private updateRigged(view: FighterView, f: Fighter, dt: number, updatePose: boolean) {
    const rig = view.rig;
    if (!rig) return;
    rig.root.position.copyFromFloats(f.pos.x, f.pos.y, f.pos.z);
    rig.root.rotation.set(0, f.yaw, 0);
    rig.root.scaling.setAll(f.scale);
    rig.root.setEnabled(true);
    this.updateRigArmorVisibility(rig, f);
    // Distant skinned fighters keep their root transform every frame, while the
    // more expensive bone/cloth pose update is throttled to 30 Hz.
    if (!updatePose) return;
    // glTF is right-handed while the game scene is left-handed. The importer keeps
    // a conversion node in the imported hierarchy; map the physical points through
    // its inverse instead of guessing which axis the loader mirrored.
    rig.root.computeWorldMatrix(true);
    rig.skeletonRoot.computeWorldMatrix(true);
    const rootWorld = rig.root.getWorldMatrix();
    const inverseSkeletonRoot = rig.skeletonRoot.getWorldMatrix().clone();
    inverseSkeletonRoot.invert();
    const p = f.parts.map((part) => {
      const wrapperLocal = this.rigLocalPoint(f, part.p);
      const scenePoint = Vector3.TransformCoordinates(wrapperLocal, rootWorld);
      return Vector3.TransformCoordinates(scenePoint, inverseSkeletonRoot);
    });
    const mid = (a: number, b: number) => Vector3.Lerp(p[a], p[b], 0.5);
    const set = (name: string, a: number, b?: number) => this.setRigBone(rig, name, p[a], b === undefined ? undefined : p[b]);

    // Every major skinning joint is driven by the same 16-point physical body used
    // by combat collision and ragdoll simulation. There is no separate canned pose.
    this.setRigBone(rig, "pelvis", p[0], p[1]);
    this.setRigBone(rig, "spine", mid(0, 1), p[1]);
    set("chest", 1, 2);
    set("neck", 2, 3);
    this.setRigBone(rig, "head", p[3], p[3].add(p[3].subtract(p[2])));
    set("shoulder.L", 4, 5); set("forearm.L", 5, 6);
    this.setRigBone(rig, "hand.L", p[6], p[6].add(new Vector3(0,-.22,.12)));
    set("shoulder.R", 7, 8); set("forearm.R", 8, 9);
    this.setRigBone(rig, "hand.R", p[9], p[9].add(new Vector3(0,-.22,.12)));
    set("thigh.L", 10, 11); set("calf.L", 11, 12);
    this.setRigBone(rig, "foot.L", p[12], p[12].add(new Vector3(0,0,.18)));
    set("thigh.R", 13, 14); set("calf.R", 14, 15);
    this.setRigBone(rig, "foot.R", p[15], p[15].add(new Vector3(0,0,.18)));

    // Armor is not baked into the body skin. Each hard plate is a rigidly skinned
    // mesh on its own armor joint, with a damped spring for inertia and collision lag.
    const chestTarget = p[1].clone();
    const shoulderL = p[4].add(new Vector3(-0.065, 0.015, 0));
    const shoulderR = p[7].add(new Vector3(0.065, 0.015, 0));
    const forearmL = mid(5, 6), forearmR = mid(8, 9);
    const thighL = mid(10, 11), thighR = mid(13, 14);
    const shinL = mid(11, 12), shinR = mid(14, 15);
    const slotMass = (zone: Zone, fallback = 0.8) => {
      const item = f.armor[zone];
      return item ? (ARMOR[item.id]?.mass ?? fallback) : fallback;
    };
    const spring = (base: number, mass: number): [number, number] => {
      const k = base / (1 + mass * 0.075);
      return [k, 4 + Math.sqrt(k) * 1.25];
    };
    const chestSpring = spring(92, slotMass("torso", 2));
    const armSpring = spring(86, slotMass("arms", 1));
    const handSpring = spring(94, slotMass("hands", .3));
    const legSpring = spring(112, slotMass("legs", 1));
    const headSpring = spring(140, slotMass("head", .5));
    const armorTargets: [string, Vector3, Vector3, number, number][] = [
      ["armor.chest", chestTarget, p[1].subtract(p[0]).normalize(), ...chestSpring],
      ["armor.shoulder.L", shoulderL, p[5].subtract(p[4]).normalize(), ...armSpring],
      ["armor.shoulder.R", shoulderR, p[8].subtract(p[7]).normalize(), ...armSpring],
      ["armor.forearm.L", forearmL, p[6].subtract(p[5]).normalize(), ...armSpring],
      ["armor.forearm.R", forearmR, p[9].subtract(p[8]).normalize(), ...armSpring],
      ["armor.thigh.L", thighL, p[11].subtract(p[10]).normalize(), ...legSpring],
      ["armor.thigh.R", thighR, p[14].subtract(p[13]).normalize(), ...legSpring],
      ["armor.greave.L", shinL, p[12].subtract(p[11]).normalize(), ...legSpring],
      ["armor.greave.R", shinR, p[15].subtract(p[14]).normalize(), ...legSpring],
      ["armor.helmet", p[3].clone(), p[3].subtract(p[2]).normalize(), ...headSpring],
      ["armor.gauntlet.L", p[6].clone(), p[6].subtract(p[5]).normalize(), ...handSpring],
      ["armor.gauntlet.R", p[9].clone(), p[9].subtract(p[8]).normalize(), ...handSpring],
    ];
    for (const [name, target, axis, stiffness, damping] of armorTargets) {
      const rotation = new Quaternion();
      Quaternion.FromUnitVectorsToRef(UP, axis.lengthSquared() > 1e-6 ? axis : UP, rotation);
      this.setSpringBone(rig, name, target, rotation, dt, stiffness, damping);
    }
    // The cloak is a 4-joint skinned cloth surface. Its spring constants are low,
    // so it trails turns, impacts and acceleration instead of behaving like a rigid board.
    const back = new Vector3(0, 0, -1);
    const capeTargets: [string, Vector3, number, number][] = [
      ["cape.top", p[1].add(new Vector3(0,.18,0)).add(back.scale(.15)), 24, 7],
      ["cape.mid", mid(0, 1).add(back.scale(.2)).add(new Vector3(0,-.08,0)), 18, 6],
      ["cape.lower", p[0].add(back.scale(.31)).add(new Vector3(0,-.32,0)), 13, 5],
      ["cape.tip", p[0].add(back.scale(.4)).add(new Vector3(0,-.68,0)), 10, 4],
    ];
    for (const [name, target, stiffness, damping] of capeTargets) {
      const rotation = new Quaternion();
      Quaternion.FromUnitVectorsToRef(UP, new Vector3(0,-1,-0.18), rotation);
      this.setSpringBone(rig, name, target, rotation, dt, stiffness, damping);
    }
    const hood = rig.bones.get("cloth.hood");
    if (hood) {
      hood.setPosition(p[3].add(new Vector3(0,0,-.025)));
      hood.setRotationQuaternion(new Quaternion());
    }
    const robe = rig.bones.get("cloth.robe");
    if (robe) robe.setPosition(p[0]);

    // Missing limbs disappear with the corresponding physical joint, leaving the
    // game simulation free to supply the stump, dropped armor and hit effects.
  }

  private updateFighter(view: FighterView, f: Fighter, controlled: Fighter | undefined, dt: number) {
    const p = f.parts.map((x) => x.p);
    const s = f.scale;
    const hound = f.kind === "hound";
    const cut = (a: number, b: number) => f.parts[a].free !== f.parts[b].free;
    if (view.rig) {
      const near = !controlled || f.id === controlled.id || flatDist(f.pos, controlled.pos) < 16;
      this.updateRigged(view, f, dt, near || (this.renderFrame & 1) === 0);
    } else {
      for (const bone of view.bones) {
        if (cut(bone.a, bone.b)) {
          // leave a stump where the limb was
          const anchor = f.parts[bone.a].free ? p[bone.b] : p[bone.a];
          this.placeBone(bone.m, anchor, add(anchor, v(0, -0.09, 0)), bone.r * 1.05);
        } else this.placeBone(bone.m, p[bone.a], p[bone.b], bone.r);
      }
      this.buildArmor(view, f);
      for (const a of view.armor) {
        a.m.setEnabled(!cut(a.a, a.b));
        this.placeSegment(a.m, lerp(p[a.a], p[a.b], a.from), lerp(p[a.a], p[a.b], a.to), a.r);
      }
      const headDir = f.parts[3].free ? v(0, 1, 0) : sub(p[3], p[2]);
      view.head.position.copyFromFloats(p[3].x, p[3].y, p[3].z);
      view.head.scaling.set(0.115 * s, 0.13 * s, (hound ? 0.19 : 0.115) * s);
      view.head.rotation.y = f.yaw;
      view.helm.position.copyFromFloats(p[3].x, p[3].y, p[3].z);
      const tilt = norm(headDir);
      view.helm.rotation.set(clamp(tilt.z * Math.cos(f.yaw) + tilt.x * Math.sin(f.yaw), -0.5, 0.5), f.yaw, 0);

      const jointIdx = [4, 7, 5, 8, 11, 14, 6, 9, 1];
      jointIdx.forEach((i, k) => {
        const j = view.joints[k];
        j.position.set(p[i].x, p[i].y, p[i].z);
        j.scaling.setAll((hound ? 0.06 : i === 1 ? 0.13 : i === 4 || i === 7 ? 0.075 : 0.052) * s);
      });

      const right = rotY(v(1, 0, 0), f.yaw);
      const fwd = rotY(v(0, 0, 1), f.yaw);
      if (hound) {
        for (let i = 0; i < 2; i++) {
          const eye = view.extras[i];
          const at = add(p[3], add(mul(right, i ? 0.05 : -0.05), add(mul(fwd, 0.16), v(0, 0.04, 0))));
          eye.position.set(at.x, at.y, at.z);
          eye.scaling.setAll(0.018);
          eye.setEnabled(f.alive);
          const ear = view.extras[2 + i];
          const e = add(p[3], add(mul(right, i ? 0.07 : -0.07), v(0, 0.14, 0)));
          ear.position.set(e.x, e.y, e.z);
          ear.scaling.set(0.035, 0.12, 0.035);
        }
        this.placeSegment(view.extras[4], p[0], add(p[0], add(mul(fwd, -0.42), v(0, 0.18, 0))), 0.035);
      } else {
        const torsoUp = norm(sub(p[1], p[0]));
        const torsoMid = lerp(p[0], p[1], 0.48);
        const torso = view.extras[0];
        torso.position.set(torsoMid.x, torsoMid.y, torsoMid.z);
        torso.scaling.set(0.205 * s, 0.275 * s, 0.145 * s);
        torso.rotation.set(0, f.yaw, 0);

        // A narrow split tabard hangs from the belt, with cloth motion following the hips.
        const tabard = view.extras[1];
        const tabAt = add(p[0], add(mul(fwd, 0.105 * s), v(0, -0.18 * s, 0)));
        tabard.position.set(tabAt.x, tabAt.y, tabAt.z);
        tabard.scaling.set(0.17 * s, 0.24 * s, 0.025 * s);
        tabard.rotation.set(f.ragdoll > 0 ? 0.25 : 0, f.yaw, 0.08 * Math.sin(f.gait));

        const belt = view.extras[2];
        belt.position.set(p[0].x, p[0].y + 0.025 * s, p[0].z);
        belt.scaling.set(0.205 * s, 0.045 * s, 0.19 * s);
        belt.rotation.y = f.yaw;
        for (let i = 0; i < 2; i++) {
          const boot = view.extras[3 + i];
          const ankle = p[i ? 15 : 12];
          const at = add(ankle, add(mul(fwd, 0.055 * s), v(0, 0.025 * s, 0)));
          boot.position.set(at.x, at.y, at.z);
          boot.scaling.set(0.095 * s, 0.105 * s, 0.17 * s);
          boot.rotation.y = f.yaw;
        }

        // Rounded shoulder guards and a fitted breastplate add a readable silhouette.
        const chestAt = add(lerp(p[0], p[1], 0.76), mul(fwd, 0.105 * s));
        const breast = view.extras[5];
        breast.position.set(chestAt.x, chestAt.y, chestAt.z);
        breast.scaling.set(f.armor.torso?.id === "breastplate" ? 0.22 * s : 0.16 * s, 0.19 * s, f.armor.torso?.id === "breastplate" ? 0.075 * s : 0.045 * s);
        breast.rotation.y = f.yaw;
        for (let i = 0; i < 2; i++) {
          const pad = view.extras[6 + i];
          const shoulder = p[i === 0 ? 4 : 7];
          pad.position.set(shoulder.x, shoulder.y, shoulder.z);
          pad.scaling.set(0.105 * s, 0.085 * s, 0.105 * s);
          pad.rotation.y = f.yaw;
        }

        // Eyes, nose and an optional hood/cloth collar keep unhelmeted faces from reading as blank spheres.
        const eyeL = view.extras[8], eyeR = view.extras[9];
        const eyeBase = add(p[3], mul(fwd, 0.093 * s));
        const eyeY = eyeBase.y + 0.022 * s;
        eyeL.position.set(eyeBase.x - right.x * 0.034 * s, eyeY, eyeBase.z - right.z * 0.034 * s);
        eyeR.position.set(eyeBase.x + right.x * 0.034 * s, eyeY, eyeBase.z + right.z * 0.034 * s);
        eyeL.scaling.set(0.012 * s, 0.009 * s, 0.009 * s);
        eyeR.scaling.copyFrom(eyeL.scaling);
        const nose = view.extras[10];
        const noseAt = add(p[3], add(mul(fwd, 0.105 * s), v(0, -0.015 * s, 0)));
        nose.position.set(noseAt.x, noseAt.y, noseAt.z);
        nose.scaling.set(0.018 * s, 0.032 * s, 0.018 * s);
        nose.rotation.x = -0.25;
        const crest = view.extras[11];
        const crestAt = add(chestAt, mul(fwd, 0.065 * s));
        crest.position.set(crestAt.x, crestAt.y + 0.015 * s, crestAt.z);
        crest.scaling.set(0.035 * s, 0.055 * s, 0.018 * s);
        crest.rotation.y = f.yaw;
        const collar = view.extras[12];
        const collarAt = add(p[2], mul(fwd, -0.01 * s));
        collar.position.set(collarAt.x, collarAt.y, collarAt.z);
        collar.scaling.set(0.12 * s, 0.09 * s, 0.12 * s);
        collar.rotation.y = f.yaw;
        collar.setEnabled(f.heroId === "pyro" || f.heroId === "witness");

        const pelvis = view.extras[13];
        pelvis.position.set(p[0].x, p[0].y - 0.035 * s, p[0].z);
        pelvis.scaling.set(0.19 * s, 0.13 * s, 0.145 * s);
        pelvis.rotation.y = f.yaw;

        for (let side = 0; side < 2; side++) {
          const sign = side === 0 ? -1 : 1;
          const hip = side === 0 ? p[10] : p[13];
          const tasset = view.extras[14 + side];
          tasset.position.set(hip.x, hip.y - 0.09 * s, hip.z + fwd.z * 0.1 * s);
          tasset.scaling.set(0.105 * s, 0.2 * s, 0.035 * s);
          tasset.rotation.set(0.14, f.yaw + sign * 0.06, 0.04 * sign);
          const knee = p[side === 0 ? 11 : 14];
          const kneecap = view.extras[16 + side];
          kneecap.position.set(knee.x, knee.y, knee.z + fwd.z * 0.055 * s + fwd.x * 0.055 * s);
          kneecap.scaling.set(0.083 * s, 0.09 * s, 0.045 * s);
          kneecap.rotation.y = f.yaw;
          this.placeSegment(view.extras[18 + side], p[side === 0 ? 11 : 14], p[side === 0 ? 12 : 15], 0.085 * s);
          this.placeSegment(view.extras[20 + side], p[side === 0 ? 5 : 8], p[side === 0 ? 6 : 9], 0.069 * s);
          const elbow = p[side === 0 ? 5 : 8];
          const rivet = view.extras[22 + side];
          rivet.position.set(elbow.x, elbow.y, elbow.z);
          rivet.scaling.setAll(0.027 * s);
          const pouch = view.extras[24 + side];
          pouch.position.set(p[0].x + right.x * sign * 0.17 * s + fwd.x * 0.04 * s, p[0].y + 0.01 * s, p[0].z + right.z * sign * 0.17 * s + fwd.z * 0.04 * s);
          pouch.scaling.set(0.055 * s, 0.075 * s, 0.04 * s);
          pouch.rotation.y = f.yaw;
        }
        const insignia = view.extras[26];
        insignia.position.set(chestAt.x, chestAt.y + 0.005 * s, chestAt.z + 0.08 * s);
        insignia.scaling.set(0.028 * s, 0.04 * s, 0.018 * s);
        insignia.rotation.y = f.yaw;
        const mantle = view.extras[27];
        const mantleAt = add(lerp(p[0], p[1], 0.72), mul(fwd, -0.12 * s));
        mantle.position.set(mantleAt.x, mantleAt.y - 0.02 * s, mantleAt.z);
        mantle.scaling.set((f.heroId === "hunter" ? 0.19 : 0.145) * s, (0.31 + Math.abs(Math.sin(f.gait)) * 0.035) * s, 0.045 * s);
        mantle.rotation.set(0.1 + Math.sin(f.gait * 0.5) * 0.07, f.yaw + Math.PI, Math.sin(f.gait) * 0.08);
        const hasMantle = f.kind === "graveknight" || f.heroId !== "knight" || f.armor.head?.id === "hood";
        mantle.setEnabled(false);
        if (view.cape) {
          view.cape.position.set(mantleAt.x, mantleAt.y + 0.04 * s, mantleAt.z);
          view.cape.scaling.setAll(s);
          view.cape.rotation.set(
            0.05 + Math.sin(f.gait * 0.5) * 0.08 + (f.ragdoll > 0 ? 0.24 : 0),
            f.yaw,
            Math.sin(f.gait) * 0.11,
          );
          view.cape.setEnabled(hasMantle);
        }
        const mouth = view.extras[28];
        mouth.position.set(eyeBase.x, eyeBase.y - 0.048 * s, eyeBase.z + 0.103 * s);
        mouth.scaling.set(0.045 * s, 0.008 * s, 0.006 * s);
        mouth.rotation.y = f.yaw;
        const brow = view.extras[29];
        brow.position.set(eyeBase.x, eyeBase.y + 0.038 * s, eyeBase.z + 0.102 * s);
        brow.scaling.set(0.08 * s, 0.012 * s, 0.012 * s);
        brow.rotation.y = f.yaw;

        const gorget = view.extras[30];
        gorget.position.set(p[2].x, p[2].y - 0.025 * s, p[2].z);
        gorget.scaling.set(0.135 * s, 0.034 * s, 0.13 * s);
        gorget.rotation.x = Math.PI / 2;
        const rivetL = view.extras[31], rivetR = view.extras[32];
        for (let i = 0; i < 2; i++) {
          const rivet = i ? rivetR : rivetL;
          rivet.position.set(chestAt.x + right.x * (i ? 0.12 : -0.12) * s + fwd.x * 0.082 * s, chestAt.y + 0.025 * s, chestAt.z + right.z * (i ? 0.12 : -0.12) * s + fwd.z * 0.082 * s);
          rivet.scaling.set(0.018 * s, 0.018 * s, 0.008 * s);
          rivet.rotation.y = f.yaw;
        }
        for (let i = 0; i < 2; i++) {
          const strap = view.extras[33 + i];
          const sh = p[i ? 7 : 4];
          strap.position.set(sh.x + fwd.x * 0.035 * s, sh.y - 0.015 * s, sh.z + fwd.z * 0.035 * s);
          strap.scaling.set(0.12 * s, 0.035 * s, 0.035 * s);
          strap.rotation.y = f.yaw;
        }
        for (let i = 0; i < 2; i++) {
          const ring = view.extras[35 + i];
          this.placeSegment(ring, p[i ? 8 : 5], p[i ? 9 : 6], 0.075 * s);
          ring.scaling.z *= 0.75;
        }
        const buckle = view.extras[37];
        buckle.position.set(p[0].x, p[0].y + 0.025 * s, p[0].z + fwd.z * 0.19 * s + fwd.x * 0.19 * s);
        buckle.scaling.set(0.045 * s, 0.055 * s, 0.018 * s);
        buckle.rotation.y = f.yaw;
        const throat = view.extras[38];
        throat.position.set(p[2].x, p[2].y - 0.025 * s, p[2].z + fwd.z * 0.04 * s);
        throat.scaling.set(0.065 * s, 0.045 * s, 0.02 * s);
        throat.rotation.y = f.yaw;
      }

      if (f.kind === "graveknight" && view.graveDetails.length) {
        const crownL = add(p[3], add(mul(right, -0.075 * s), v(0, 0.105 * s, -0.025 * s)));
        const crownR = add(p[3], add(mul(right, 0.075 * s), v(0, 0.105 * s, -0.025 * s)));
        const crownC = add(p[3], v(0, 0.16 * s, -0.04 * s));
        const details = view.graveDetails;
        details[0].position.set(crownL.x, crownL.y, crownL.z);
        details[1].position.set(crownR.x, crownR.y, crownR.z);
        details[2].position.set(crownC.x, crownC.y, crownC.z);
        orient(details[0], add(mul(right, -0.34), v(0, 0.95, 0)));
        orient(details[1], add(mul(right, 0.34), v(0, 0.95, 0)));
        orient(details[2], add(mul(fwd, -0.12), v(0, 1, 0)));
        details[0].scaling.set(0.085 * s, 0.22 * s, 0.085 * s);
        details[1].scaling.copyFrom(details[0].scaling);
        details[2].scaling.set(0.07 * s, 0.19 * s, 0.07 * s);
        for (let i = 0; i < 2; i++) {
          const shoulder = p[i === 0 ? 4 : 7];
          const spike = details[3 + i];
          const at = add(shoulder, add(mul(right, (i === 0 ? -1 : 1) * 0.055 * s), v(0, 0.06 * s, 0)));
          spike.position.set(at.x, at.y, at.z);
          orient(spike, add(mul(right, i === 0 ? -0.62 : 0.62), v(0, 0.72, 0)));
          spike.scaling.set(0.075 * s, 0.19 * s, 0.075 * s);
        }
      }
    }

    this.buildWeapon(view, f);
    const grip = gripWorld(f);
    let dir = rotY(f.weapon.dir, f.yaw);
    if (f.ragdoll > 0 || !f.alive) dir = norm(v(dir.x, -0.15, dir.z));
    view.weapon.position.set(grip.x, grip.y, grip.z);
    orient(view.weapon, dir);
    view.weapon.setEnabled(hasWeapon(f));

    if (f.shield && !view.shield) view.shield = this.shieldModel(f);
    if (view.shield) {
      view.shield.setEnabled(!!f.shield);
      if (f.shield) {
        const sh = shieldWorld(f);
        const c = sh?.c ?? p[6];
        view.shield.position.set(c.x, c.y, c.z);
        orient(view.shield, sh?.n ?? v(0, 1, 0));
        const dmg = 1 - f.shield.hp / f.shield.max;
        const cracks = view.shield.metadata as InstancedMesh[];
        cracks[0].setEnabled(dmg > 0.3);
        cracks[1].setEnabled(dmg > 0.65);
      } else {
        view.shield.dispose();
        view.shield = null;
      }
    }

    const swingSpeed = len(f.weapon.omega);
    view.trailT = Math.max(0, view.trailT - dt);
    if (dt > 0 && f.alive && f.ragdoll <= 0 && hasWeapon(f) && swingSpeed > 6 && view.trailT <= 0) {
      const trailAt = add(grip, mul(dir, weaponLength(f) * 0.68));
      this.burst(f.weapon.fire > 0 ? "ember" : "spark", trailAt, mul(dir, -1.6), f.weapon.fire > 0 ? 2 : 1, 0.012, -0.7);
      view.trailT = 0.055;
    }

    const burning = f.weapon.fire > 0 && hasWeapon(f);
    view.flame.setEnabled(burning);
    if (burning) {
      const at = add(grip, mul(dir, weaponLength(f) * 0.75));
      view.flame.position.set(at.x, at.y + 0.08, at.z);
      const fl = 0.8 + Math.sin(this.world.time * 30) * 0.2;
      view.flame.scaling.set(0.1 * fl, 0.4 * fl, 0.1 * fl);
      if (dt > 0 && Math.random() < Math.min(1, dt * 24)) this.burst("ember", at, v(0, 1.4, 0), 1, 0.025, -1);
    }

    if (view.marker) {
      const ally = controlled && f.team === controlled.team && f.id !== controlled.id && f.alive;
      view.marker.setEnabled(!!ally);
      view.marker.position.set(p[3].x, p[3].y + 0.42, p[3].z);
      view.marker.scaling.set(0.05, 0.085, 0.05);
    }

    if (dt > 0 && f.alive) {
      const bleed = Object.values(f.injuries).reduce((a, i) => a + i.bleed, 0);
      if (bleed > 0.003 && Math.random() < Math.min(1, bleed * 6 * dt * 60)) this.burst("blood", p[1], v(0, -0.5, 0), 1, 0.022, 9);
    }
  }

  /* ── effects ── */

  private burst(mat: string, pos: V3, vel: V3, count: number, size: number, gravity: number, shape: Shape = "sphere") {
    for (let i = 0; i < count && this.particles.length < 380; i++) {
      const m = this.inst(shape, mat, undefined, false);
      m.position.set(pos.x, pos.y, pos.z);
      m.scaling.setAll(size * (0.6 + Math.random() * 0.8));
      const spread = count > 1 ? 2.2 : 0.3;
      this.particles.push({
        m, gravity, size: m.scaling.x, shrink: gravity <= 0,
        vel: add(vel, v((Math.random() - 0.5) * spread, (Math.random() - 0.3) * spread, (Math.random() - 0.5) * spread)),
        ttl: 0.35 + Math.random() * 0.7,
      });
    }
  }

  private decal(pos: V3) {
    const d = this.inst("cyl", "blood", undefined, false);
    d.position.set(pos.x, 0.012 + Math.random() * 0.004, pos.z);
    const s = 0.06 + Math.random() * 0.16;
    d.scaling.set(s, 0.004, s * (0.5 + Math.random()));
    d.rotation.y = Math.random() * 6;
    this.decals.push(d);
    if (this.decals.length > 140) this.decals.shift()!.dispose();
  }

  effect(fx: Fx) {
    const { pos, dir, power } = fx;
    switch (fx.type) {
      case "blood":
        this.burst("blood", pos, mul(dir, 1.8), Math.round(8 * power), 0.035, 9);
        this.decal(add(pos, mul(dir, 0.5 + Math.random())));
        break;
      case "sever":
        this.burst("blood", pos, mul(dir, 2), 30, 0.05, 9);
        for (let i = 0; i < 6; i++) this.decal(add(pos, v((Math.random() - 0.5) * 2, 0, (Math.random() - 0.5) * 2)));
        break;
      case "spark": case "clang": case "stuck": this.burst("spark", pos, mul(dir, 1), Math.round(7 * power), 0.018, 6, "box"); break;
      case "metalbreak": this.burst("plate", pos, v(0, 2, 0), 12, 0.07, 9, "box"); break;
      case "wood": this.burst("wood", pos, mul(dir, 1), 6, 0.055, 9, "box"); break;
      case "shieldbreak": this.burst("wood", pos, add(mul(dir, 2), v(0, 2, 0)), 28, 0.14, 9, "box"); break;
      case "thud": case "dust": this.burst("dust", add(pos, v(0, 0.1, 0)), v(0, 0.3, 0), 5, 0.07, -0.2); break;
      case "flame": this.burst("ember", pos, v(0, 1.5, 0), 8, 0.05, -1); break;
      case "explode": this.burst("ember", add(pos, v(0, 0.3, 0)), v(0, 2.5, 0), 30, 0.14, 2); break;
      case "rift": this.burst("rift", pos, v(0, 0.8, 0), 22, 0.05, -0.5, "gem"); break;
      case "shrine": this.burst("spark", pos, v(0, 3, 0), 26, 0.07, 1, "gem"); break;
      case "forge": this.burst("spark", pos, v(0, 2, 0), 16, 0.025, 7, "box"); break;
      case "barrier": this.burst("rift", pos, mul(dir, -1), 10, 0.04, 0, "gem"); break;
      case "bell":
        for (let i = 0; i < 40; i++) {
          const a = (i / 40) * Math.PI * 2;
          this.burst("spark", v(pos.x, 0.4, pos.z), v(Math.cos(a) * 9, 0, Math.sin(a) * 9), 1, 0.08, -0.1, "box");
        }
        break;
      case "death": this.burst("dust", pos, v(0, 0.6, 0), 14, 0.06, -0.4); break;
    }
  }

  private dyn(key: string, make: () => TransformNode, alive: Set<string>) {
    alive.add(key);
    let n = this.dynamic.get(key);
    if (!n) {
      n = make();
      this.dynamic.set(key, n);
    }
    return n;
  }

  private updateDynamic() {
    const w = this.world;
    const alive = new Set<string>();
    for (const d of w.drops) {
      const n = this.dyn("d" + d.id, () => this.weaponModel(d.weapon, WEAPONS[d.weapon].length * (d.broken ? 0.45 : 1), d.broken), alive);
      n.position.set(d.pos.x, d.pos.y, d.pos.z);
      orient(n, d.dir);
    }
    for (const p of w.projectiles) {
      const n = this.dyn("p" + p.id, () => {
        if (p.kind !== "flask") return this.weaponModel(p.weapon, WEAPONS[p.weapon].length);
        const t = new TransformNode("flask", this.scene);
        this.piece(t, "sphere", "bronze", [0, 0, 0], [0.11, 0.11, 0.11]);
        this.piece(t, "cone", "ember", [0, 0.16, 0], [0.06, 0.18, 0.06]);
        return t;
      }, alive);
      n.position.set(p.pos.x, p.pos.y, p.pos.z);
      if (p.kind === "thrown") orient(n, v(Math.sin(p.age * 16), Math.cos(p.age * 16), 0.2));
      else orient(n, p.vel);
    }
    for (const fire of w.fires) {
      const n = this.dyn("f" + fire.id, () => {
        const t = new TransformNode("fire", this.scene);
        for (let i = 0; i < 22; i++) {
          const a = i * 2.4;
          const r = Math.sqrt(i / 22) * fire.r * 0.9;
          this.piece(t, "cone", "ember", [Math.cos(a) * r, 0.25, Math.sin(a) * r], [0.14, 0.55, 0.14]);
        }
        return t;
      }, alive);
      n.position.set(fire.pos.x, 0, fire.pos.z);
      n.scaling.y = 0.75 + Math.sin(w.time * 17 + fire.id) * 0.25;
      if (Math.random() < 0.6) this.burst("ember", add(fire.pos, v((Math.random() - 0.5) * fire.r, 0.3, (Math.random() - 0.5) * fire.r)), v(0, 1.8, 0), 1, 0.04, -0.6);
    }
    for (const trap of w.traps) {
      const n = this.dyn("t" + trap.id, () => {
        const t = new TransformNode("trap", this.scene);
        this.piece(t, "cyl", "rust", [0, 0.02, 0], [0.34, 0.03, 0.34]);
        for (let i = 0; i < 8; i++) {
          const a = (i / 8) * Math.PI * 2;
          this.piece(t, "cone", "plate", [Math.cos(a) * 0.3, 0.09, Math.sin(a) * 0.3], [0.03, 0.14, 0.03]);
        }
        return t;
      }, alive);
      n.position.set(trap.pos.x, 0, trap.pos.z);
    }
    for (const node of w.nodes) {
      const n = this.dyn("n" + node.id, () => {
        const t = new TransformNode("node", this.scene);
        this.piece(t, "gem", "under", [0, 0.3, 0], [0.55, 0.45, 0.55]);
        this.piece(t, "gem", "iron", [0.18, 0.62, 0], [0.22, 0.32, 0.22]);
        this.piece(t, "gem", "iron", [-0.22, 0.5, 0.12], [0.16, 0.24, 0.16]);
        return t;
      }, alive);
      n.position.set(node.pos.x, 0, node.pos.z);
      n.scaling.y = 0.4 + node.charge * 0.6;
    }
    for (const [key, n] of this.dynamic) {
      if (!alive.has(key)) {
        n.dispose();
        this.dynamic.delete(key);
      }
    }
    w.shrines.forEach((s, i) => {
      const view = this.shrineViews[i];
      view.crystal.rotation.y = w.time * 0.7;
      view.crystal.position.y = 2.4 + Math.sin(w.time * 1.5 + i) * 0.15;
      const c = s.owner === 0 ? [0.95, 0.26, 0.07] : s.owner === 1 ? [0.1, 0.45, 1] : [0.45, 0.4, 0.3];
      view.mat.emissiveColor.set(c[0], c[1], c[2]);
    });
    w.relics.forEach((r, i) => {
      const view = this.relicViews[i];
      view.crystal.rotation.y = w.time * 0.5;
      const k = 0.25 + (r.integrity / 1000) * 0.35;
      view.crystal.scaling.set(k, k * 1.9, k);
      view.crystal.setEnabled(r.integrity > 0);
      view.barrier.setEnabled(w.barrier[r.team]);
    });
  }

  render(dt: number, yaw: number, pitch: number, lock: Fighter | null) {
    this.renderFrame++;
    const w = this.world;
    const controlled = w.fighters.find((f) => f.id === w.controlledId);
    const seen = new Set<number>();
    for (const f of w.fighters) {
      seen.add(f.id);
      let view = this.views.get(f.id);
      if (!view) {
        view = this.buildView(f);
        this.views.set(f.id, view);
      }
      if (!view.rig && !view.rigLoading && !view.rigFailed && controlled && (f.id === controlled.id || flatDist(f.pos, controlled.pos) < 38)) {
        void this.beginRigLoad(view, f);
      }
      this.updateFighter(view, f, controlled, dt);
    }
    for (const [id, view] of this.views) {
      if (!seen.has(id)) {
        this.disposeView(view);
        this.views.delete(id);
      }
    }
    for (const fx of w.fx) this.effect(fx);
    w.fx.length = 0;
    this.updateDynamic();

    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.ttl -= dt;
      p.vel.y -= p.gravity * dt;
      p.m.position.x += p.vel.x * dt;
      p.m.position.y = Math.max(0.02, p.m.position.y + p.vel.y * dt);
      p.m.position.z += p.vel.z * dt;
      if (p.shrink) p.m.scaling.setAll(p.size * clamp(p.ttl * 2, 0, 1));
      if (p.ttl <= 0) {
        p.m.dispose();
        this.particles.splice(i, 1);
      }
    }

    if (controlled) {
      const root = controlled.pos;
      // Fixed shoulder camera: follow the stable character root, not the ragdoll pelvis jitter.
      // Target lock never changes the shoulder offset or camera yaw.
      const fwd = v(Math.sin(yaw), 0, Math.cos(yaw));
      const right = v(Math.cos(yaw), 0, -Math.sin(yaw));
      const s = controlled.scale;
      const anchor = add(v(root.x, Math.max(0.55, root.y) + 1.34 * s, root.z), mul(right, 0.54 * s));
      let desiredDistance = clamp(this.camDistance, 2.15, 5.8);
      for (let d = 0.65; d <= desiredDistance; d += 0.22) {
        const probe = sub(anchor, mul(fwd, d));
        if (collideWalls(w, probe, 0.2, 1.75)) {
          desiredDistance = Math.max(1.05, d - 0.22);
          break;
        }
      }
      this.currentDistance += (desiredDistance - this.currentDistance) * (1 - Math.exp(-dt * 9));
      const want = sub(anchor, mul(fwd, this.currentDistance));
      want.y += 0.24 + Math.sin(pitch) * this.currentDistance * 0.72;
      Vector3.LerpToRef(this.camPos, V(want), 1 - Math.exp(-dt * 10), this.camPos);
      this.camera.position.copyFrom(this.camPos);
      const target = add(anchor, add(mul(fwd, 3.25), v(0, -0.06, 0)));
      Vector3.LerpToRef(this.camTarget, V(target), 1 - Math.exp(-dt * 12), this.camTarget);
      this.camera.setTarget(this.camTarget);
      this.sun.position.set(root.x + 18, 32, root.z - 16);
      // move the few real lights to the torches closest to the player
      const nearest: { point: Vector3; distanceSq: number }[] = [];
      for (const point of this.torchSpots) {
        const dx = point.x - root.x, dz = point.z - root.z;
        const distanceSq = dx * dx + dz * dz;
        if (nearest.length < this.torchLights.length) nearest.push({ point, distanceSq });
        else {
          let farthest = 0;
          for (let i = 1; i < nearest.length; i++) if (nearest[i].distanceSq > nearest[farthest].distanceSq) farthest = i;
          if (distanceSq < nearest[farthest].distanceSq) nearest[farthest] = { point, distanceSq };
        }
      }
      for (let i = 0; i < this.torchLights.length; i++) {
        if (nearest[i]) this.torchLights[i].position.copyFrom(nearest[i].point);
        this.torchLights[i].intensity = 1.2 + Math.sin(w.time * 11 + i * 2) * 0.18;
      }
    }
    if (controlled) {
      const root = controlled.parts[0].p;
      for (const mote of this.motes) {
        const a = mote.phase + w.time * mote.speed;
        mote.m.position.set(root.x + Math.cos(a) * mote.radius + Math.sin(w.time * 0.2 + mote.phase) * mote.drift, mote.height + Math.sin(w.time * 0.45 + mote.phase) * 0.35, root.z + Math.sin(a) * mote.radius);
      }
    }
    this.scene.render();
    // Adaptive quality uses hysteresis to avoid switching settings every few frames.
    if (dt > 0) {
      const fps = this.engine.getFps();
      if (!this.lowQuality) {
        this.slowTime = fps < 42 ? this.slowTime + dt : Math.max(0, this.slowTime - dt * 0.7);
        if (this.slowTime > 3.5) {
          this.lowQuality = true;
          this.glow.isEnabled = false;
          this.scene.shadowsEnabled = false;
          this.engine.setHardwareScalingLevel(1.3);
          for (let i = 0; i < this.motes.length; i++) this.motes[i].m.setEnabled(i % 2 === 1);
          for (let i = 1; i < this.torchLights.length; i++) this.torchLights[i].setEnabled(false);
          this.recoveryTime = 0;
          this.slowTime = 0;
        }
      } else {
        this.recoveryTime = fps > 57 ? this.recoveryTime + dt : 0;
        if (this.recoveryTime > 12) {
          this.lowQuality = false;
          this.glow.isEnabled = true;
          this.scene.shadowsEnabled = true;
          this.engine.setHardwareScalingLevel(1.0);
          for (const mote of this.motes) mote.m.setEnabled(true);
          for (const light of this.torchLights) light.setEnabled(true);
          this.slowTime = 0;
          this.recoveryTime = 0;
        }
      }
    }
  }

  resize() {
    this.engine.resize();
  }

  dispose() {
    const containers = [...this.characterAssetLoads.values()];
    this.scene.dispose();
    this.engine.dispose();
    // AssetContainer templates are kept outside the live scene for reuse. Dispose
    // them after scene teardown so shared geometry/materials are no longer in use.
    for (const pending of containers) {
      void pending.then((container) => container.dispose()).catch((error) => {
        console.warn("[Ashes and Iron] Character asset cleanup failed.", error);
      });
    }
    this.characterAssetLoads.clear();
    this.views.clear();
    this.imageTextures.clear();
    this.surfaceTextures.clear();
    this.mats.clear();
    this.templates.clear();
  }
}
