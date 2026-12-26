// Plantilla del script HScript (.hxc) que replica el gameplay de Funky Maker
// dentro de Friday Night Funkin' (v0.8.x, sistema de mods Polymod).
//
// Es una traducción directa del código del juego (Godot):
//   screens/gameplay/stage/stage.gd         -> cámara, objetos, proyección
//   screens/gameplay/stage/stage_object.gd  -> animaciones de los objetos
//   screens/gameplay/gameplay_events.gd     -> eventos y "action packs"
//   screens/gameplay/gameplay.gd            -> notas de las líneas del bot, vida
//   screens/gameplay/hud/health_bar.gd      -> iconos de la barra de vida
// Las notas del jugador (línea 0) y del enemigo (línea 1) las dibuja FNF; las
// demás líneas solo animan personajes (en Funky Maker tampoco se ven).

/**
 * @param {object} o
 * @param {string} o.className   nombre único de la clase
 * @param {string} o.stageId     id del escenario (data/stages/<id>.json)
 * @param {string} o.dataPath    ruta del JSON con los datos (sin "data/" ni ".json")
 * @param {boolean} o.pillarbox  niveles verticales a 2:3 como Funky Maker en PC
 * @param {string} [o.intro]     imagen de la intro "Made with Funky Maker" ('' = sin intro)
 */
export function makeStageScript({ className, stageId, dataPath, pillarbox, intro = '' }) {
  return `// Generado por el conversor Funky Maker -> FNF. No editar a mano: se
// regenera al convertir. Replica el gameplay de Funky Maker (cámara, objetos,
// eventos, action packs, vida e iconos) leyendo data/${dataPath}.json.
import flixel.FlxCamera;
import flixel.FlxG;
import flixel.FlxSprite;
import flixel.math.FlxMath;
import funkin.Conductor;
import funkin.Paths;
import funkin.Preferences;
import funkin.play.PlayState;
import funkin.play.stage.Stage;
import haxe.Json;
import openfl.utils.Assets;

class ${className} extends Stage
{
  // --- Constantes de Funky Maker ---
  var WORLD_W:Float = 2160;
  var WORLD_H:Float = 1920;
  var MAX_POINTS:Float = 30;
  // Vida de FNF (0..2) = puntos de Funky Maker (0..30) * K
  var K:Float = 2.0 / 30.0;
  // FNF da esta vida por segundo al mantener una nota larga (Constants.HEALTH_HOLD_BONUS_PER_SECOND)
  var FNF_HOLD_BONUS:Float = 6.0 / 100.0 * 2.0;
  var PILLARBOX:Bool = ${pillarbox ? 'true' : 'false'};
  // Intro "Made with Funky Maker" (solo al entrar a la canción, no al reiniciar)
  var INTRO:String = '${intro}';
  var INTRO_HOLD:Float = 1.1;
  var INTRO_FADE:Float = 0.45;
  var introState:Int = 0; // 0 nada, 1 pendiente, 2 en pantalla, 3 terminada
  var introT:Float = 0;
  var introStarted:Bool = false;
  var introSprites:Array<FlxSprite> = [];

  var D:Dynamic = null;
  var ready:Bool = false;
  var bpm:Float = 100;
  var landscape:Bool = false;
  var curves:Array<Dynamic> = [];

  // Atlas: páginas y fotogramas ya resueltos [pack][anim][frame] = {c: colección, f: FlxFrame, k: escala}
  var pages:Array<Dynamic> = [];
  var frameCache:Array<Dynamic> = [];

  // Objetos del escenario
  var objs:Array<Dynamic> = [];
  var flashSprites:Array<FlxSprite> = [];
  var iconSprites:Array<FlxSprite> = [];
  // PlayState al que pertenecen los iconos (se crean de nuevo en cada partida)
  var iconOwner:Dynamic = null;
  // Cámara de los objetos "Sobre el HUD" (justo encima de camHUD)
  var camAbove:FlxCamera = null;
  var camAboveOwner:Dynamic = null;
  var hasAbove:Bool = false;

  // Cámara (Stage.gd)
  var cams:Array<Dynamic> = [];
  var camProgress:Float = 1;
  var camSpeed:Float = 0.1;
  var camTargetId:Int = 0;
  var camCurve:Int = 0;
  var zoomMultiplier:Float = 1;
  var zoomEvent:Float = 1;
  var camOffX:Float = 0;
  var camOffY:Float = 0;
  var rectX:Float = 0;
  var rectY:Float = 0;
  var rectW:Float = 1080;
  var rectH:Float = 1920;
  var baseW:Float = 1080;
  var baseH:Float = 1920;
  var oX:Float = 540; var oY:Float = 960; var oS:Float = 1;
  var tX:Float = 540; var tY:Float = 960; var tS:Float = 1;
  var cX:Float = 540; var cY:Float = 960; var cS:Float = 1;
  var beatCounter:Int = 0;
  var currentBeat:Int = 0;

  // Partida (gameplay.gd)
  var time:Float = 0;
  var cameraAuto:Bool = true;
  // Opacidad de la interfaz (acción GUI): flechas del jugador, del enemigo y barra de vida
  var guiA:Array<Float> = [1, 1, 1];
  var guiApplied:Array<Float> = [1, 1, 1];
  var notes:Array<Dynamic> = [];
  var progress:Array<Dynamic> = [];
  var holdNow:Array<Bool> = [false, false, false, false];
  var holdNote:Array<Int> = [-1, -1, -1, -1];
  var holdRegen:Array<Bool> = [true, true, true, true];

  // Eventos (gameplay_events.gd)
  var events:Array<Dynamic> = [];
  var packs:Array<Dynamic> = [];
  var packFlags:Array<Dynamic> = [];
  var evIndex:Int = 0;
  var effects:Array<Dynamic> = [];

  // Iconos (health_bar.gd)
  var icons:Array<Int> = [-1, -1];
  var iconScale:Float = 1;
  var iconT:Array<Float> = [0, 0];

  function new()
  {
    super('${stageId}');
  }

  // ---------------------------------------------------------------------------
  // Carga
  // ---------------------------------------------------------------------------

  override function buildStage()
  {
    // FNF reutiliza la MISMA instancia del escenario entre partidas (la mata al
    // salir y la revive al volver): hay que empezar siempre desde cero.
    cleanup();
    super.buildStage();
    D = Json.parse(Assets.getText(Paths.json('${dataPath}')));
    bpm = D.bpm;
    landscape = D.landscape;
    curves = D.curves;
    cams = D.cams;
    events = D.ev;
    packs = D.ap;
    packFlags = D.pf;

    for (p in 0...D.pages.length)
    {
      var coll = Paths.getSparrowAtlas(D.pages[p]);
      // Que Flixel no libere la textura al cambiar de página un sprite.
      if (coll != null && coll.parent != null) coll.parent.destroyOnNoUse = false;
      pages.push(coll);
    }
    for (pi in 0...D.packs.length)
    {
      var pack = D.packs[pi];
      var anims = [];
      for (ai in 0...pack.a.length)
      {
        var a = pack.a[ai];
        var list = [];
        for (fi in 0...a.f.length)
        {
          var fr = a.f[fi];
          var coll = pages[fr[0]];
          var f = coll != null ? coll.getByName(fr[1]) : null;
          list.push({c: coll, f: f, k: fr[2]});
        }
        anims.push(list);
      }
      frameCache.push(anims);
    }

    for (i in 0...D.objs.length)
    {
      var spr = new FlxSprite();
      spr.zIndex = 10 + i;
      spr.visible = false;
      add(spr);
      // Después de add(): FlxSpriteGroup copia su scrollFactor a los hijos.
      spr.scrollFactor.set(0, 0);
      objs.push({
        spr: spr, transforms: null, wx: 0.0, wy: 0.0, sx: 1.0, sy: 1.0, fx: 1.0, fy: 1.0,
        strum: -1, visible: true, alpha: 1.0, fixed: false, r: 255, g: 255, b: 255,
        pack: -1, anim: 0, framePos: 0.0, hold: false, animDelay: 0.0, swap: false,
        above: D.objs[i].ah == true
      });
      if (D.objs[i].ah == true) hasAbove = true;
    }
    refresh();
    resetAll();
    introState = INTRO != '' ? 1 : 0;
    ready = true;
  }

  function newFlash():FlxSprite
  {
    var f = new FlxSprite();
    f.makeGraphic(1, 1, 0xFFFFFFFF);
    f.origin.set(0, 0);
    f.zIndex = 100000 + flashSprites.length;
    f.visible = false;
    add(f);
    f.scrollFactor.set(0, 0);
    refresh();
    flashSprites.push(f);
    return f;
  }

  /** Estado inicial de la partida (Gameplay.reset + Stage.reset + GameplayEvents.reset + HealthBar.reset). */
  function resetAll()
  {
    // Objetos
    for (i in 0...D.objs.length)
    {
      var d = D.objs[i];
      var o = objs[i];
      o.transforms = d.tr;
      applyTransform(o, 0);
      o.strum = d.s;
      o.visible = d.v;
      o.alpha = d.o;
      o.fixed = d.fx;
      o.swap = d.sw == true;
      o.r = d.c[0]; o.g = d.c[1]; o.b = d.c[2];
      o.pack = -1;
      o.anim = 0;
      o.framePos = 0.0;
      o.hold = false;
      o.animDelay = 0.0;
      setPack(o, d.p);
      o.anim = 0;
      o.framePos = 0.0;
    }
    // Notas (copia que se va modificando)
    notes = [];
    progress = [];
    for (s in 0...D.notes.length)
    {
      var line = [];
      var prog = [];
      for (c in 0...4)
      {
        var col = [];
        var src:Array<Dynamic> = D.notes[s][c];
        for (n in src) col.push({start: n[0], dur: n[1], press: n[2], miss: n[3], pressed: false});
        line.push(col);
        prog.push(0);
      }
      notes.push(line);
      progress.push(prog);
    }
    for (c in 0...4) { holdNow[c] = false; holdNote[c] = -1; holdRegen[c] = true; }
    cameraAuto = true;
    guiA = [1, 1, 1];
    currentBeat = 0;
    // Cámara
    camProgress = 1;
    camSpeed = 0.1;
    camTargetId = cams.length - 1 < 1 ? cams.length - 1 : 1;
    setTargetFromCam(camTargetId);
    oX = tX; oY = tY; oS = tS;
    cX = tX; cY = tY; cS = tS;
    camCurve = 0;
    zoomMultiplier = 1;
    zoomEvent = 1;
    camOffX = 0; camOffY = 0;
    beatCounter = 0;
    rectX = 0; rectY = 0; rectW = 1080; rectH = 1920;
    // Eventos
    evIndex = 0;
    effects = [];
    // Iconos
    icons = [D.icons[0], D.icons[1]];
    iconScale = 1;
    time = Conductor.instance.songPosition / 1000.0;
  }

  // ---------------------------------------------------------------------------
  // Objetos (stage_object.gd)
  // ---------------------------------------------------------------------------

  function applyTransform(o:Dynamic, i:Int)
  {
    var t = o.transforms[i];
    o.wx = t[0]; o.wy = t[1];
    o.sx = t[2]; o.sy = t[3];
    o.fx = t[4]; o.fy = t[5];
  }

  function packAnimCount(p:Int):Int
  {
    if (p < 0) return 0;
    return D.packs[p].a.length;
  }

  function setPack(o:Dynamic, p:Int)
  {
    if (p < 0 || p >= D.packs.length) return;
    o.pack = p;
    if (o.anim >= packAnimCount(p)) o.anim = 0;
    o.framePos = 0.0;
  }

  function animInfo(o:Dynamic):Dynamic
  {
    if (o.pack < 0) return null;
    var a = D.packs[o.pack].a;
    if (o.anim < a.length) return a[o.anim];
    return null;
  }

  function setAnim(o:Dynamic, num:Int, delay:Bool, bypass:Bool)
  {
    if (o.animDelay > 0 && !bypass) return;
    if (o.pack < 0 || num < 0 || num >= packAnimCount(o.pack)) return;
    o.anim = num;
    o.framePos = 0.0;
    if (delay) o.animDelay = 10.0;
  }

  /** StageObject.pose: con "Swap L/R" la izquierda (1) y la derecha (4) se intercambian. */
  function pose(o:Dynamic, num:Int):Int
  {
    if (o.swap)
    {
      if (num == 1) return 4;
      if (num == 4) return 1;
    }
    return num;
  }

  function setAnimByStrumline(strum:Int, num:Int)
  {
    for (o in objs)
    {
      if (o.strum != strum) continue;
      var n = pose(o, num);
      if (o.anim != n) setAnim(o, n, false, false);
      o.framePos = 0.0;
    }
  }

  function holdAnimByStrumline(strum:Int, num:Int)
  {
    for (o in objs)
    {
      if (o.strum != strum) continue;
      if (num != -1 && o.anim != pose(o, num)) setAnim(o, pose(o, num), false, false);
      o.hold = true;
      var info = animInfo(o);
      if (info != null && o.framePos >= info.n) o.framePos = Math.max(0.0, o.framePos - 2.0);
    }
  }

  function advanceObject(o:Dynamic, delta:Float, speed:Float)
  {
    var info = animInfo(o);
    if (info == null) return;
    if (o.animDelay > 0) o.animDelay -= delta * 60.0;
    o.framePos += delta * info.fps * speed;
    var lim:Float = info.n - 1 < 2 ? info.n - 1 : 2;
    if (o.hold && o.framePos >= lim) o.framePos = 0.0;
    if (o.framePos >= info.n)
    {
      if (!info.loop)
      {
        o.framePos = info.n - 1;
      }
      else
      {
        o.framePos = o.framePos % info.n;
        if (o.strum > -1 && o.anim != 0)
        {
          o.framePos = 0.0;
          o.anim = 0;
        }
      }
    }
    o.hold = false;
  }

  /** Coloca el sprite según la cámara (StageObject.place). */
  function placeObject(o:Dynamic, viewW:Float, viewH:Float)
  {
    var spr:FlxSprite = o.spr;
    var info = animInfo(o);
    if (info == null)
    {
      o.visible = false;
      spr.visible = false;
      return;
    }
    var idx = Std.int(o.framePos);
    if (idx < 0) idx = 0;
    if (idx > info.n - 1) idx = info.n - 1;
    var fr = frameCache[o.pack][o.anim][idx];
    if (fr == null || fr.f == null || !o.visible)
    {
      spr.visible = false;
      return;
    }
    if (spr.frames != fr.c) spr.frames = fr.c;
    spr.frame = fr.f;
    var k:Float = fr.k;
    spr.antialiasing = info.aa;
    spr.color = rgb(o.r, o.g, o.b);
    spr.alpha = o.alpha;
    var px:Float = 0;
    var py:Float = 0;
    var scx:Float = 1;
    var scy:Float = 1;
    if (o.fixed)
    {
      var fixedScale = viewW / baseW;
      px = o.wx * viewW;
      py = o.wy * viewH;
      scx = o.sx * info.sc * fixedScale;
      scy = o.sy * info.sc * fixedScale;
    }
    else
    {
      var cscale = viewW / rectW;
      px = (o.wx - rectX * o.fx) * cscale;
      py = (o.wy - rectY * o.fy) * cscale;
      scx = o.sx * info.sc * cscale;
      scy = o.sy * info.sc * cscale;
    }
    spr.origin.set(info.ox * k, info.oy * k);
    spr.offset.set(0, 0);
    spr.scale.set(scx / k, scy / k);
    spr.x = px - info.ox * k;
    spr.y = py - info.oy * k;
    spr.visible = true;
  }

  // ---------------------------------------------------------------------------
  // Cámara (stage.gd)
  // ---------------------------------------------------------------------------

  function setTargetFromCam(i:Int)
  {
    if (i < 0 || i >= cams.length)
    {
      tX = 540; tY = 960; tS = 1;
      return;
    }
    tX = cams[i][0]; tY = cams[i][1]; tS = cams[i][2];
  }

  function setCamera(id:Int, wait:Bool, speed:Float)
  {
    if (id < 0 || id >= cams.length) return;
    if (wait && camProgress < 1.0) return;
    var c = cams[id];
    if (tX == c[0] && tY == c[1] && Math.abs(tS - c[2]) < 0.00001) return;
    camCurve = 0;
    camSpeed = speed;
    tX = c[0]; tY = c[1]; tS = c[2];
    oX = cX; oY = cY; oS = cS;
    camProgress = 0.0;
    camTargetId = id;
  }

  function rgb(r:Float, g:Float, b:Float):Int
  {
    return 0xFF000000 | (Std.int(r) << 16) | (Std.int(g) << 8) | Std.int(b);
  }

  function clampG(v:Float, lo:Float, hi:Float):Float
  {
    // CLAMP de Godot: primero el mínimo, luego el máximo
    return v < lo ? lo : (v > hi ? hi : v);
  }

  function sampleCurve(ci:Int, t:Float):Float
  {
    var lut:Array<Float> = curves[ci];
    if (t <= 0) return lut[0];
    if (t >= 1) return lut[lut.length - 1];
    var f = t * (lut.length - 1);
    var i = Std.int(f);
    var r = f - i;
    return lut[i] + (lut[i + 1] - lut[i]) * r;
  }

  function updateCamera(viewW:Float, viewH:Float)
  {
    var w = sampleCurve(camCurve, camProgress);
    var hw = rectW / 2.0;
    var hh = rectH / 2.0;
    var ax = clampG(oX, hw, WORLD_W - hw);
    var ay = clampG(oY, hh, WORLD_H - hh);
    var bx = clampG(tX, hw, WORLD_W - hw);
    var by = clampG(tY, hh, WORLD_H - hh);
    cX = ax + (bx - ax) * w;
    cY = ay + (by - ay) * w;
    cS = oS + (tS - oS) * w;
    var ratioH = viewH / Math.max(1.0, viewW);
    var ratioW = viewW / Math.max(1.0, viewH);
    if (landscape)
    {
      if ((1080.0 / 1920.0) / ratioH < 1.0) { baseW = 1080.0 * ratioW; baseH = 1080.0; }
      else { baseW = 1920.0; baseH = 1920.0 * ratioH; }
    }
    else
    {
      if ((1920.0 / 1080.0) / ratioH < 1.0) { baseW = 1920.0 * ratioW; baseH = 1920.0; }
      else { baseW = 1080.0; baseH = 1080.0 * ratioH; }
    }
    var sw = baseW * cS * zoomMultiplier * zoomEvent;
    var sh = baseH * cS * zoomMultiplier * zoomEvent;
    var px = cX - sw / 2.0;
    var py = cY - sh / 2.0;
    if (px < 0) px = 0;
    if (py < 0) py = 0;
    if (px + sw > WORLD_W) px = WORLD_W - sw;
    if (py + sh > WORLD_H) py = WORLD_H - sh;
    rectX = px + camOffX;
    rectY = py + camOffY;
    rectW = sw;
    rectH = sh;
  }

  // ---------------------------------------------------------------------------
  // Action packs (gameplay_events.gd)
  // ---------------------------------------------------------------------------

  function packActions(id:Int):Array<Dynamic>
  {
    if (id < 0 || id >= packs.length) return [];
    return packs[id];
  }

  /** [regeneración, puntuación, cambia la vida, hace daño] precalculados por el conversor. */
  function flags(id:Int):Array<Bool>
  {
    if (id < 0 || id >= packFlags.length) return [true, true, false, false];
    return packFlags[id];
  }

  function noteDamage(n:Dynamic, points:Float):Array<Float>
  {
    var defaultMiss = true;
    var onMissDmg:Float = 2.5;
    var onPressDmg:Float = 0.0;
    for (a in packActions(n.press))
    {
      if (a.y != 'PH') continue;
      if (a.op == 2) onPressDmg = points - a.v;
      else
      {
        onPressDmg += (a.op == 1 ? 1.0 : -1.0) * a.v;
        if (a.op == 1) { onMissDmg = 0.0; defaultMiss = false; }
        if (points - onPressDmg <= a.mh) onPressDmg = points - a.mh;
      }
    }
    for (a in packActions(n.miss))
    {
      if (a.y != 'PH') continue;
      if (defaultMiss) { defaultMiss = false; onMissDmg = 0.0; }
      if (a.op == 2) onMissDmg = points - a.v;
      else
      {
        onMissDmg += (a.op == 1 ? 1.0 : -1.0) * a.v;
        if (points - onMissDmg <= a.mh) onMissDmg = points - a.mh;
      }
    }
    return [onPressDmg, onMissDmg];
  }

  function runActionPack(id:Int, t:Float)
  {
    for (a in packActions(id)) execute(a, t);
  }

  function removeEffects(y:String, obj:Int)
  {
    var i = effects.length - 1;
    while (i >= 0)
    {
      var e = effects[i];
      if (e.y == y && (obj == -999 || e.a.o == obj)) effects.splice(i, 1);
      i--;
    }
  }

  function getPoints():Float
  {
    return PlayState.instance.health / K;
  }

  function setPoints(p:Float)
  {
    PlayState.instance.health = p * K;
  }

  function hasObject(i:Int):Bool
  {
    return i >= 0 && i < objs.length;
  }

  function execute(a:Dynamic, t:Float)
  {
    switch (a.y)
    {
      case 'F', 'S':
        effects.push({y: a.y, a: a, progress: 0.0, timer: 0.0});
      case 'C':
        if (a.m == 1)
        {
          cameraAuto = false;
          setCamera(a.tg, false, 0.02);
          camCurve = a.e;
        }
        else
        {
          cameraAuto = true;
        }
        camSpeed = a.sp;
      case 'I':
        if (a.p >= 0 && a.tg >= 0 && a.tg <= 1) icons[a.tg] = a.p;
      case 'SS':
        if (hasObject(a.o)) setPack(objs[a.o], a.p);
      case 'CC':
        if (hasObject(a.o)) objs[a.o].strum = a.s;
      case 'AN':
        if (hasObject(a.o)) setAnim(objs[a.o], a.an, true, true);
      case 'VI':
        if (hasObject(a.o)) objs[a.o].visible = a.v;
      case 'OP':
        if (!hasObject(a.o)) return;
        removeEffects('OP', a.o);
        if (a.tt == 0)
        {
          objs[a.o].alpha = a.v;
          return;
        }
        effects.push({y: 'OP', a: a, progress: 0.0, init: objs[a.o].alpha});
      case 'PH':
        var pts = getPoints();
        if (a.op == 2) pts = clampG(a.v, 0.0, MAX_POINTS);
        else if (a.op == 0) pts = Math.min(pts + a.v, MAX_POINTS);
        else if (a.op == 1)
        {
          if (pts < a.mh) return;
          pts = Math.max(pts - a.v, a.mh);
        }
        setPoints(pts);
      case 'RP':
        runActionPack(a.pk, t);
      case 'SW':
        if (hasObject(a.o)) objs[a.o].swap = a.v;
      case 'GUI':
        removeEffects('GUI', -999);
        if (a.tt == 0)
        {
          guiA = [a.t[0], a.t[1], a.t[2]];
          return;
        }
        effects.push({y: 'GUI', a: a, progress: 0.0, init: [guiA[0], guiA[1], guiA[2]]});
      case 'BC':
        if (hasObject(a.o)) { objs[a.o].r = a.r; objs[a.o].g = a.g; objs[a.o].b = a.b; }
      case 'CZ':
        removeEffects('CZ', -999);
        if (a.tt == 0)
        {
          zoomEvent = a.v;
          return;
        }
        effects.push({y: 'CZ', a: a, progress: 0.0, init: zoomEvent});
      case 'PS':
        if (!hasObject(a.o)) return;
        var o = objs[a.o];
        if (a.tr < 0 || a.tr >= o.transforms.length) return;
        removeEffects('PS', a.o);
        if (a.tt == 0)
        {
          applyTransform(o, a.tr);
          return;
        }
        effects.push({y: 'PS', a: a, progress: 0.0, ox: o.wx, oy: o.wy, osx: o.sx, osy: o.sy, ofx: o.fx, ofy: o.fy});
    }
  }

  function processEffects(step:Float)
  {
    var i = effects.length - 1;
    while (i >= 0)
    {
      var e = effects[i];
      var a = e.a;
      switch (e.y)
      {
        case 'F':
          if (e.progress >= 1.0) effects.splice(i, 1);
          else e.progress = clampG(e.progress + step * a.sp, 0.0, 1.0);
        case 'S':
          if (e.timer > 0.0)
          {
            e.timer -= step * a.tu;
          }
          else
          {
            var dir = FlxG.random.float(0, Math.PI * 2);
            camOffX = Math.cos(dir) * a.st;
            camOffY = -Math.sin(dir) * a.st;
            e.progress += 1.0;
            e.timer = a.d;
            if (e.progress >= a.n)
            {
              camOffX = 0; camOffY = 0;
              effects.splice(i, 1);
            }
          }
        case 'OP':
          if (e.progress >= 1.0) effects.splice(i, 1);
          else
          {
            e.progress = clampG(e.progress + step * a.sp, 0.0, 1.0);
            objs[a.o].alpha = e.init + (a.v - e.init) * e.progress;
          }
        case 'GUI':
          if (e.progress >= 1.0) effects.splice(i, 1);
          else
          {
            e.progress = clampG(e.progress + step * a.sp, 0.0, 1.0);
            var gw = sampleCurve(a.e, e.progress);
            for (k in 0...3) guiA[k] = clampG(e.init[k] + (a.t[k] - e.init[k]) * gw, 0.0, 1.0);
          }
        case 'CZ':
          if (e.progress >= 1.0) effects.splice(i, 1);
          else
          {
            e.progress = clampG(e.progress + step * a.sp, 0.0, 1.0);
            zoomEvent = e.init + (a.v - e.init) * sampleCurve(a.e, e.progress);
          }
        case 'PS':
          if (e.progress >= 1.0) effects.splice(i, 1);
          else
          {
            e.progress = clampG(e.progress + step * a.sp, 0.0, 1.0);
            var o = objs[a.o];
            var t = o.transforms[a.tr];
            var w = sampleCurve(a.e, e.progress);
            o.wx = e.ox + (t[0] - e.ox) * w;
            o.wy = e.oy + (t[1] - e.oy) * w;
            o.sx = e.osx + (t[2] - e.osx) * w;
            o.sy = e.osy + (t[3] - e.osy) * w;
            o.fx = e.ofx + (t[4] - e.ofx) * w;
            o.fy = e.ofy + (t[5] - e.ofy) * w;
          }
      }
      i--;
    }
  }

  function runEvents()
  {
    while (evIndex < events.length)
    {
      var ev = events[evIndex];
      if (ev.t > time) break;
      evIndex++;
      var list:Array<Dynamic> = ev.a;
      for (a in list) execute(a, ev.t);
    }
  }

  // ---------------------------------------------------------------------------
  // Notas
  // ---------------------------------------------------------------------------

  function noteIndex(noteData:Dynamic):Int
  {
    var ps:Array<Dynamic> = noteData.params;
    if (ps == null) return -1;
    for (p in ps) if (p.name == 'fm') return Std.int(p.value);
    return -1;
  }

  function playerNote(col:Int, k:Int):Dynamic
  {
    if (notes.length == 0 || k < 0 || k >= notes[0][col].length) return null;
    return notes[0][col][k];
  }

  /** Línea del bot (Gameplay._process_as_bot con botplay = false). */
  function processBotNote(s:Int, c:Int)
  {
    var k:Int = progress[s][c];
    var column:Array<Dynamic> = notes[s][c];
    if (k >= column.length) return;
    var n = column[k];
    if (n.start < time && cameraAuto) setCamera(0, true, 0.02);
    if (n.start >= time) return;
    if (n.dur <= 0)
    {
      progress[s][c] = k + 1;
      botPressed(s, c, n, true);
      return;
    }
    if (!n.pressed)
    {
      n.pressed = true;
      botPressed(s, c, n, true);
    }
    else
    {
      holdAnimByStrumline(s, c + 1);
    }
    n.dur = Math.max(n.dur - Math.abs(n.start - time), 0.0);
    n.start = time;
    if (n.dur <= 0) progress[s][c] = k + 1;
  }

  function botPressed(s:Int, c:Int, n:Dynamic, animation:Bool)
  {
    if (n.press != -1) runActionPack(n.press, time);
    if (animation) setAnimByStrumline(s, c + 1);
  }

  /** Cámara automática con las notas del jugador (Gameplay._process_as_player / bot). */
  function processPlayerCamera()
  {
    if (notes.length == 0) return;
    var bot = PlayState.instance.isBotPlayMode;
    for (c in 0...4)
    {
      if (holdNow[c])
      {
        if (cameraAuto) setCamera(1, true, 0.02);
        continue;
      }
      var column:Array<Dynamic> = notes[0][c];
      var k:Int = progress[0][c];
      // Las notas que ya pasaron del margen de acierto cuentan como procesadas
      while (k < column.length && column[k].start - time < -0.15) k++;
      progress[0][c] = k;
      if (k >= column.length) continue;
      var st:Float = column[k].start;
      if (bot)
      {
        if (st < time && cameraAuto) setCamera(1, true, 0.02);
      }
      else if (Math.abs(st - time) < 0.1 && cameraAuto)
      {
        setCamera(1, true, 0.02);
      }
    }
  }

  override function onNoteHit(event:HitNoteScriptEvent)
  {
    super.onNoteHit(event);
    if (!ready || event.note == null || event.note.noteData == null) return;
    var nd = event.note.noteData;
    if (Std.int(nd.data / 4) != 0) return; // las del enemigo las lleva el script
    var col:Int = nd.data % 4;
    var k = noteIndex(nd);
    var n = playerNote(col, k);
    var bot = PlayState.instance.isBotPlayMode;
    if (n != null && bot)
    {
      // El botplay de Funky Maker falla adrede las notas que hacen más daño al pulsarlas.
      var dmg = noteDamage(n, getPoints());
      if (dmg[0] > dmg[1])
      {
        event.cancelEvent();
        return;
      }
    }
    setAnimByStrumline(0, col + 1);
    if (n == null) return;
    if (progress[0][col] <= k) progress[0][col] = k + 1;
    if (n.press != -1) runActionPack(n.press, time);
    var f = flags(n.press);
    if (!bot) event.healthChange = f[0] ? 0.7 * K : 0.0;
    if (n.dur > 0)
    {
      holdNote[col] = k;
      holdRegen[col] = f[0];
    }
  }

  override function onNoteMiss(event:NoteScriptEvent)
  {
    super.onNoteMiss(event);
    if (!ready || event.note == null || event.note.noteData == null) return;
    var nd = event.note.noteData;
    if (Std.int(nd.data / 4) != 0) return;
    var col:Int = nd.data % 4;
    var k = noteIndex(nd);
    var n = playerNote(col, k);
    if (n != null && progress[0][col] <= k) progress[0][col] = k + 1;
    var penalty = true;
    var animation = true;
    if (n != null)
    {
      if (n.miss != -1 && n.miss < packs.length)
      {
        runActionPack(n.miss, time);
        if (flags(n.miss)[2]) penalty = false;
      }
      if (n.press != -1 && penalty && n.press < packs.length)
      {
        if (flags(n.press)[3])
        {
          penalty = false;
          animation = false;
        }
      }
    }
    if (animation) setAnimByStrumline(0, 5);
    var change:Float = penalty ? -2.5 * K : 0.0;
    if (PlayState.instance.isBotPlayMode) PlayState.instance.health += change;
    else event.healthChange = change;
  }

  override function onNoteGhostMiss(event:GhostMissNoteScriptEvent)
  {
    super.onNoteGhostMiss(event);
    if (!ready) return;
    // FNF solo avisa si el ghost tapping está desactivado: Funky Maker lo cuenta como fallo.
    setAnimByStrumline(0, 5);
    event.healthChange = -2.5 * K;
  }

  /** Notas largas del jugador: animación, vida de Funky Maker y fin de la nota. */
  function processPlayerHolds(delta:Float)
  {
    var st = PlayState.instance.playerStrumline;
    var now = [false, false, false, false];
    if (st != null && st.holdNotes != null)
    {
      for (h in st.holdNotes.members)
      {
        if (h == null || !h.alive || h.noteData == null) continue;
        if (h.hitNote && !h.missedNote && h.sustainLength > 0)
        {
          var d:Int = h.noteData.data % 4;
          if (d >= 0 && d < 4) now[d] = true;
        }
      }
    }
    var bot = PlayState.instance.isBotPlayMode;
    for (c in 0...4)
    {
      if (now[c])
      {
        holdAnimByStrumline(0, -1);
        if (!bot)
        {
          // FNF ya suma FNF_HOLD_BONUS por segundo; se ajusta a lo de Funky Maker (0.2 cada 0.1 s).
          var fm = holdRegen[c] ? 2.0 * K : 0.0;
          PlayState.instance.health += (fm - FNF_HOLD_BONUS) * delta;
        }
      }
      else if (holdNow[c])
      {
        // Fin de la nota larga (soltada o completada): +0.075 si regenera
        if (!bot && holdRegen[c]) PlayState.instance.health += 0.075 * K;
        holdNote[c] = -1;
      }
      holdNow[c] = now[c];
    }
  }

  // ---------------------------------------------------------------------------
  // Bucle principal
  // ---------------------------------------------------------------------------

  override function onUpdate(event:UpdateScriptEvent)
  {
    super.onUpdate(event);
    if (!ready || PlayState.instance == null) return;
    var ps = PlayState.instance;
    var delta:Float = event.elapsed;
    var speed:Float = ps.playbackRate;
    time = Conductor.instance.songPosition / 1000.0;

    // La cámara de FNF no se usa: la cámara de Funky Maker se proyecta a mano.
    ps.cameraZoomRate = 0;
    var cam = FlxG.camera;
    cam.target = null;
    cam.zoom = 1;
    cam.scroll.set(0, 0);
    applyViewport();
    ensureAboveCamera();
    syncAboveCamera();
    if (ps.currentStage != null)
    {
      if (ps.currentStage.getBoyfriend() != null) ps.currentStage.getBoyfriend().visible = false;
      if (ps.currentStage.getDad() != null) ps.currentStage.getDad().visible = false;
      if (ps.currentStage.getGirlfriend() != null) ps.currentStage.getGirlfriend().visible = false;
    }

    // 1. Notas (Gameplay._process)
    processPlayerCamera();
    for (s in 1...notes.length) for (c in 0...4) processBotNote(s, c);
    processPlayerHolds(delta);

    // Pulsos (solo con la música sonando)
    if (time >= 0)
    {
      var b = Math.floor(time * (bpm / 60.0));
      if (b != currentBeat)
      {
        currentBeat = b;
        beatCounter++;
        if (beatCounter >= 4)
        {
          beatCounter -= 4;
          if (Preferences.zoomCamera) zoomMultiplier = 0.99;
        }
        iconScale = 1.1;
      }
    }

    // 2. Eventos (GameplayEvents._process): primero los efectos, luego los eventos
    processEffects(delta * 60.0 * speed);
    runEvents();

    // 3. Escenario (Stage._process)
    var f = delta * 60.0;
    var lf = clampG(0.1 * f, 0.0, 1.0);
    zoomMultiplier = zoomMultiplier + (1.0 - zoomMultiplier) * lf;
    camOffX = camOffX + (0 - camOffX) * lf;
    camOffY = camOffY + (0 - camOffY) * lf;
    if (camProgress < 1.0) camProgress = Math.min(1.0, camProgress + f * camSpeed);
    var viewW:Float = cam.width;
    var viewH:Float = cam.height;
    updateCamera(viewW, viewH);
    for (o in objs) advanceObject(o, delta, speed);
    for (o in objs) placeObject(o, viewW, viewH);
    drawFlashes(viewW, viewH);

    // 4. HUD
    if (ps.camHUD != null) ps.camHUD.zoom = 1.0 + 3.0 * (1.0 - zoomMultiplier);
    applyGui();
    updateIcons(delta);
    updateIntro(delta);
  }

  /** Opacidad de cada parte de la interfaz (acción GUI). Solo se toca lo que cambia. */
  function applyGui()
  {
    var ps = PlayState.instance;
    for (k in 0...3)
    {
      var v:Float = guiA[k];
      if (v == guiApplied[k]) continue;
      guiApplied[k] = v;
      if (k < 2)
      {
        var st = k == 0 ? ps.playerStrumline : ps.opponentStrumline;
        if (st != null)
        {
          st.alpha = v;
          st.visible = v > 0;
        }
      }
      else
      {
        var parts:Array<Dynamic> = [ps.healthBarBG, ps.healthBar, ps.scoreText];
        for (spr in parts)
        {
          if (spr == null) continue;
          spr.alpha = v;
          spr.visible = v > 0;
        }
      }
    }
  }

  // ---------------------------------------------------------------------------
  // Objetos "Sobre el HUD" (cámara propia encima de camHUD)
  // ---------------------------------------------------------------------------

  function ensureAboveCamera()
  {
    var ps = PlayState.instance;
    if (!hasAbove || ps == null || ps.camHUD == null) return;
    if (camAbove != null && camAboveOwner == ps) return;
    camAbove = new FlxCamera();
    camAbove.bgColor = 0x00000000;
    camAboveOwner = ps;
    FlxG.cameras.add(camAbove, false);
    // Justo encima del HUD y debajo de cutscenes, pausa y controles táctiles.
    try
    {
      FlxG.cameras.list.remove(camAbove);
      FlxG.cameras.list.insert(FlxG.cameras.list.indexOf(ps.camHUD) + 1, camAbove);
      FlxG.game.setChildIndex(camAbove.flashSprite, FlxG.game.getChildIndex(ps.camHUD.flashSprite) + 1);
    }
    catch (e:Dynamic) {}
    for (o in objs) if (o.above) o.spr.cameras = [camAbove];
  }

  function syncAboveCamera()
  {
    if (camAbove == null) return;
    var cam = FlxG.camera;
    if (camAbove.width != cam.width || camAbove.height != cam.height) camAbove.setSize(cam.width, cam.height);
    camAbove.x = cam.x;
    camAbove.y = cam.y;
  }

  // ---------------------------------------------------------------------------
  // Intro "Made with Funky Maker"
  // ---------------------------------------------------------------------------

  override function onCountdownStart(event:CountdownScriptEvent)
  {
    super.onCountdownStart(event);
    if (!ready || introState != 1) return;
    // Primera vez que se abre la canción: se retrasa la cuenta atrás hasta que
    // acabe la intro (al reiniciar no se vuelve a ver).
    var ps = PlayState.instance;
    if (ps == null || ps.camCutscene == null)
    {
      introState = 3;
      return;
    }
    event.cancel();
    introState = 2;
    introT = 0;
    introStarted = false;
    var cam = ps.camCutscene;
    var bg = new FlxSprite();
    bg.makeGraphic(1, 1, 0xFF000000);
    add(bg);
    bg.scrollFactor.set(0, 0);
    bg.cameras = [cam];
    bg.origin.set(0, 0);
    bg.scale.set(cam.width + 4, cam.height + 4);
    bg.x = -2;
    bg.y = -2;
    bg.zIndex = 200000;
    introSprites.push(bg);
    var logo = new FlxSprite();
    logo.loadGraphic(Paths.image(INTRO));
    add(logo);
    logo.scrollFactor.set(0, 0);
    logo.cameras = [cam];
    logo.antialiasing = true;
    var h:Float = Math.min(cam.height * 0.24, 170);
    var sc:Float = h / logo.frameHeight;
    logo.origin.set(0, 0);
    logo.scale.set(sc, sc);
    var m:Float = cam.height * 0.045;
    logo.x = cam.width - logo.frameWidth * sc - m;
    logo.y = cam.height - logo.frameHeight * sc - m;
    logo.alpha = 0;
    logo.zIndex = 200001;
    introSprites.push(logo);
    refresh();
  }

  function updateIntro(delta:Float)
  {
    if (introState != 2) return;
    introT += delta;
    var ps = PlayState.instance;
    if (introT >= INTRO_HOLD && !introStarted)
    {
      introStarted = true;
      introState = 3;
      // La cuenta atrás empieza mientras la intro se desvanece.
      ps.startCountdown();
      introState = 2;
    }
    var fade:Float = introT < INTRO_HOLD ? 1.0 : 1.0 - (introT - INTRO_HOLD) / INTRO_FADE;
    if (fade <= 0)
    {
      removeIntro();
      introState = 3;
      return;
    }
    var logoIn:Float = clampG(introT / 0.3, 0.0, 1.0);
    if (introSprites.length > 1)
    {
      introSprites[0].alpha = fade;
      introSprites[1].alpha = fade * logoIn;
    }
  }

  function removeIntro()
  {
    for (spr in introSprites)
    {
      if (spr == null) continue;
      remove(spr, true);
      spr.destroy();
    }
    introSprites = [];
  }

  function applyViewport()
  {
    var cam = FlxG.camera;
    if (!landscape && PILLARBOX)
    {
      // Como Funky Maker en PC: los niveles verticales se ven a 2:3 con bandas negras.
      var w = Std.int(FlxG.height * 2 / 3);
      if (cam.width != w) cam.setSize(w, FlxG.height);
      cam.x = Std.int((FlxG.width - w) / 2);
    }
  }

  function restoreViewport()
  {
    var cam = FlxG.camera;
    if (cam != null && cam.width != FlxG.width)
    {
      cam.setSize(FlxG.width, FlxG.height);
      cam.x = 0;
    }
  }

  function drawFlashes(viewW:Float, viewH:Float)
  {
    var used = 0;
    for (e in effects)
    {
      if (e.y != 'F') continue;
      var a = e.a;
      var al = a.a + (0 - a.a) * e.progress;
      if (al <= 0) continue;
      var f = used < flashSprites.length ? flashSprites[used] : newFlash();
      used++;
      f.color = rgb(a.r, a.g, a.b);
      f.alpha = al;
      f.x = 0;
      f.y = 0;
      f.scale.set(viewW, viewH);
      f.visible = true;
    }
    for (i in used...flashSprites.length) flashSprites[i].visible = false;
  }

  // ---------------------------------------------------------------------------
  // Iconos de la barra de vida (health_bar.gd)
  // ---------------------------------------------------------------------------

  function ensureIcons()
  {
    var ps = PlayState.instance;
    if (ps == null || ps.camHUD == null) return;
    if (iconSprites.length == 2 && iconOwner == ps) return;
    iconSprites = [];
    iconOwner = ps;
    for (i in 0...2)
    {
      var spr = new FlxSprite();
      spr.cameras = [ps.camHUD];
      spr.zIndex = 851;
      spr.visible = false;
      var at = ps.iconP1 != null ? ps.members.indexOf(ps.iconP1) : -1;
      if (at >= 0) ps.insert(at + 1, spr);
      else ps.add(spr);
      iconSprites.push(spr);
    }
  }

  function updateIcons(delta:Float)
  {
    var ps = PlayState.instance;
    if (ps.healthBar == null) return;
    ensureIcons();
    if (iconSprites.length < 2) return;
    if (ps.iconP1 != null) ps.iconP1.visible = false;
    if (ps.iconP2 != null) ps.iconP2.visible = false;
    iconT[0] += delta;
    iconT[1] += delta;
    if (iconScale > 1.0) iconScale = Math.max(1.0, iconScale - delta * 60.0 * 0.02);
    var points = getPoints();
    var value = clampG((MAX_POINTS - points) / MAX_POINTS, 0.0, 1.0);
    // Unión entre las dos partes de la barra de FNF
    var bar = ps.healthBar;
    var hv:Float = bar.value;
    var jx:Float = bar.x + bar.width * (1.0 - clampG(hv / 2.0, 0.0, 1.0));
    var cy:Float = bar.y + bar.height / 2.0;
    placeIcon(iconSprites[0], icons[0], value < 0.25 ? 1 : 0, iconT[0], jx, cy, true);
    placeIcon(iconSprites[1], icons[1], value > 0.75 ? 1 : 0, iconT[1], jx, cy, false);
  }

  function placeIcon(spr:FlxSprite, pack:Int, which:Int, t:Float, jx:Float, cy:Float, enemy:Bool)
  {
    if (pack < 0 || pack >= D.packs.length || D.packs[pack].a.length <= which)
    {
      // Sin sprite: se deja el icono normal de FNF
      spr.visible = false;
      var ps = PlayState.instance;
      if (enemy && ps.iconP2 != null) { ps.iconP2.visible = guiA[2] > 0; ps.iconP2.alpha = guiA[2]; }
      if (!enemy && ps.iconP1 != null) { ps.iconP1.visible = guiA[2] > 0; ps.iconP1.alpha = guiA[2]; }
      return;
    }
    var info = D.packs[pack].a[which];
    var idx = Std.int(t * info.fps) % info.n;
    if (idx < 0) idx = 0;
    var fr = frameCache[pack][which][idx];
    if (fr == null || fr.f == null)
    {
      spr.visible = false;
      return;
    }
    if (spr.frames != fr.c) spr.frames = fr.c;
    spr.frame = fr.f;
    var k:Float = fr.k;
    var size:Float = 150;
    var s:Float = Math.min(size / info.fw, size / info.fh) * iconScale;
    spr.antialiasing = info.aa;
    spr.origin.set((enemy ? info.fw : 0) * k, info.fh / 2.0 * k);
    spr.offset.set(0, 0);
    spr.scale.set(s / k, s / k);
    spr.x = jx - spr.origin.x;
    spr.y = cy - spr.origin.y;
    spr.alpha = guiA[2];
    spr.visible = guiA[2] > 0;
  }

  // ---------------------------------------------------------------------------
  // Ciclo de vida
  // ---------------------------------------------------------------------------

  override function onSongRetry(event:SongRetryEvent)
  {
    super.onSongRetry(event);
    // Reiniciar no vuelve a mostrar la intro.
    if (introState == 2) removeIntro();
    if (introState != 0) introState = 3;
    if (camAbove != null) camAbove.visible = true;
    if (ready) resetAll();
  }

  override function onGameOver(event:ScriptEvent)
  {
    super.onGameOver(event);
    restoreViewport();
    var ps = PlayState.instance;
    // El Boyfriend de FNF sigue ahí (marca los tiempos de la música de muerte) pero no
    // se ve: la pantalla la dibuja scripts/modules (makeGameOverScript).
    if (ps != null && ps.currentStage != null && ps.currentStage.getBoyfriend() != null) ps.currentStage.getBoyfriend().visible = false;
    if (ps != null && ps.camHUD != null) ps.camHUD.zoom = 1;
    if (camAbove != null) camAbove.visible = false;
  }

  override function onDestroy(event:ScriptEvent)
  {
    restoreViewport();
    cleanup();
    super.onDestroy(event);
  }

  /** Quita y libera todo lo creado por el script (sprites, texturas, estado). */
  function cleanup()
  {
    ready = false;
    for (o in objs)
    {
      var spr:FlxSprite = o.spr;
      if (spr == null) continue;
      remove(spr, true);
      spr.destroy();
    }
    objs = [];
    for (f in flashSprites)
    {
      if (f == null) continue;
      remove(f, true);
      f.destroy();
    }
    flashSprites = [];
    // Los iconos son del PlayState, que los destruye él mismo al salir.
    for (spr in iconSprites)
    {
      if (spr != null && iconOwner != null && iconOwner == PlayState.instance)
      {
        PlayState.instance.remove(spr, true);
        spr.destroy();
      }
    }
    iconSprites = [];
    iconOwner = null;
    removeIntro();
    introState = 0;
    // La cámara "Sobre el HUD" es del PlayState (FlxG.cameras.reset la destruye al salir).
    if (camAbove != null && camAboveOwner != null && camAboveOwner == PlayState.instance)
    {
      FlxG.cameras.remove(camAbove, true);
    }
    camAbove = null;
    camAboveOwner = null;
    hasAbove = false;
    guiA = [1, 1, 1];
    guiApplied = [1, 1, 1];
    for (coll in pages)
    {
      // Devolver las texturas a FNF para que pueda liberarlas.
      if (coll != null && coll.parent != null) coll.parent.destroyOnNoUse = true;
    }
    pages = [];
    frameCache = [];
    effects = [];
    notes = [];
    progress = [];
    evIndex = 0;
  }
}
`;
}

/**
 * Módulo con la pantalla de muerte: una flecha de Funky Maker que se parte y
 * "GAME OVER", igual para todos los niveles. La música y los controles son los de FNF.
 */
export function makeGameOverScript({ className, moduleId, stageIds }) {
  return `// Generado por el conversor Funky Maker -> FNF.
import flixel.FlxG;
import flixel.FlxSprite;
import funkin.Paths;
import funkin.modding.module.Module;
import funkin.play.GameOverSubState;
import funkin.play.PlayState;

class ${className} extends Module
{
  var STAGES:Array<String> = [${stageIds.map((s) => `'${s}'`).join(', ')}];
  var over:Dynamic = null;
  var left:FlxSprite = null;
  var right:FlxSprite = null;
  var title:FlxSprite = null;
  var retry:FlxSprite = null;
  var t:Float = 0;
  var pulse:Float = 0;
  var heal:Float = 0;

  function new()
  {
    super('${moduleId}');
  }

  function piece(name:String, size:Float):FlxSprite
  {
    var s = new FlxSprite();
    s.loadGraphic(Paths.image('fm/gameover-' + name));
    s.antialiasing = true;
    s.scrollFactor.set(0, 0);
    s.scale.set(size, size);
    s.alpha = 0;
    over.add(s);
    return s;
  }

  function center(s:FlxSprite, x:Float, y:Float)
  {
    s.x = x - s.frameWidth / 2;
    s.y = y - s.frameHeight / 2;
  }

  override function onSubStateOpenEnd(event:SubStateScriptEvent)
  {
    super.onSubStateOpenEnd(event);
    var ps = PlayState.instance;
    if (ps == null || ps.currentStage == null) return;
    if (GameOverSubState.instance == null || event.targetState != GameOverSubState.instance) return;
    // Solo en los niveles de este mod
    if (STAGES.indexOf(ps.currentStage.id) < 0) return;
    over = GameOverSubState.instance;
    t = 0;
    pulse = 0;
    heal = 0;
    left = piece('left', 1);
    right = piece('right', 1);
    title = piece('text', 1);
    retry = piece('retry', 1);
    place(0);
  }

  override function onBeatHit(event:SongTimeScriptEvent)
  {
    super.onBeatHit(event);
    if (over != null) pulse = 1;
  }

  override function onUpdate(event:UpdateScriptEvent)
  {
    super.onUpdate(event);
    if (over == null) return;
    if (GameOverSubState.instance != over)
    {
      // Se cerró: FNF ya destruyó los sprites
      forget();
      return;
    }
    place(event.elapsed);
  }

  override function onSubStateCloseEnd(event:SubStateScriptEvent)
  {
    super.onSubStateCloseEnd(event);
    if (over != null && event.targetState == over) forget();
  }

  function forget()
  {
    over = null;
    left = null;
    right = null;
    title = null;
    retry = null;
  }

  function ease(v:Float):Float
  {
    if (v <= 0) return 0;
    if (v >= 1) return 1;
    return 1 - (1 - v) * (1 - v) * (1 - v);
  }

  function place(delta:Float)
  {
    t += delta;
    pulse = Math.max(0, pulse - delta * 3);
    // Al reintentar, la flecha se vuelve a unir
    if (over.isEnding == true) heal = Math.min(1, heal + delta * 4);
    var cx:Float = FlxG.width / 2;
    var cy:Float = FlxG.height * 0.38;
    var broken:Float = ease((t - 0.35) / 0.5) * (1 - ease(heal));
    var hit:Float = 1 - ease(t / 0.35);
    var shake:Float = hit * 14 * Math.sin(t * 90);
    var size:Float = 1 + 0.25 * hit + 0.05 * pulse + 0.12 * Math.sin(heal * 3.14159);
    var sink:Float = 10 * Math.sin(t * 1.6) * broken;

    left.scale.set(size, size);
    right.scale.set(size, size);
    left.angle = -14 * broken;
    right.angle = 14 * broken;
    center(left, cx + shake - 42 * broken, cy + sink);
    center(right, cx + shake + 42 * broken, cy + 16 * broken - sink);
    left.alpha = ease(t / 0.1);
    right.alpha = left.alpha;

    var tin:Float = ease((t - 0.7) / 0.35);
    title.alpha = tin;
    title.scale.set(1.35 - 0.35 * tin, 1.35 - 0.35 * tin);
    center(title, cx, FlxG.height * 0.73);

    var rin:Float = ease((t - 1.5) / 0.4);
    retry.alpha = rin * (0.6 + 0.4 * pulse) * (1 - heal);
    center(retry, cx, FlxG.height * 0.87);
  }
}
`;
}

/** Script con los tipos de nota (skins de flecha de Funky Maker). */
export function makeNoteKindScript({ classPrefix, kinds }) {
  const imports = 'import funkin.play.notes.notekind.NoteKind;\n\n';
  return imports + kinds.map((k, i) => `class ${classPrefix}Skin${k.skin}NoteKind extends NoteKind
{
  function new()
  {
    super('${k.kind}', '${k.description.replace(/'/g, '')}', '${k.style}');
  }
}
`).join('\n');
}
