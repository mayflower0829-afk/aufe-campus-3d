"""从校园源工程同步数据、路网和程序化三维模型。"""
import argparse
import importlib.util
import json
from pathlib import Path
from mobile_model import optimize

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("web", type=Path, help="网页源工程目录")
parser.add_argument("--data-only", action="store_true", help="只同步数据，保留小程序的独立模型和路网代码")
args = parser.parse_args()
root = args.web.resolve()
lib = Path(__file__).resolve().parents[1] / 'miniprogram/lib'
def section(text, start, stop):
    return text[text.index(start):text.index(stop, text.index(start))]
def save(name, text):
    (lib / name).write_text(text, encoding='utf8')
spec = importlib.util.spec_from_file_location('campus_build', root/'src/build.py')
build = importlib.util.module_from_spec(spec)
spec.loader.exec_module(build)
data = json.loads(build.build_data_js().split('=', 1)[1].strip().rstrip(';'))
save('data.js', 'module.exports='+json.dumps(data, ensure_ascii=False,separators=(',',':'))+';\n')
if args.data_only:
    raise SystemExit(0)
three = (root/'vendor/three.min.js').read_text()
# 原生环境无 window。此处允许尚未绑定浏览器动画上下文时释放渲染器。
three = three.replace('stop:function(){t.cancelAnimationFrame(i),e=!1}',
                      'stop:function(){t&&t.cancelAnimationFrame(i),e=!1}')
save('three.js', three)
a,b,c=[(root/f'src/app.{i}.js').read_text() for i in range(1,4)]
math=section(a,'const clamp =','const isMobile')
routes=section(c,'function roadPoints(','function showWalkingRoute(')
save('routes.js',"const THREE=require('./three');\n"+math+routes+
     '\nmodule.exports={roadPoints,walkingGraph,findWalkingRoute,walkingDirections,nearestWalkingPoint};\n')
tex=section(a,'const texCache =','/* ===== 对外暴露')
tex=section(tex,'const texCache =','function makeCanvas(')+tex[tex.index('function roundRect('):]
tex=tex.replace('new THREE.CanvasTexture(c)','canvasTexture(c,null)')
b=b.replace('new THREE.CanvasTexture(c)','canvasTexture(c,null)')
c=c.replace(routes,'').replace('renderer.domElement.clientHeight','renderer.domElement.height/renderer.getPixelRatio()')
# 让页面在模型生成失败时能够给出反馈。
c=c.replace("console.warn('[campus3d] 构建失败：' + b.name, err);","throw new Error(b.name+'：'+err.message);")
prefix="""const THREE=require('./three');
const {roadPoints}=require('./routes');
const DATA=require('./data');
const SCHOOL=DATA.school, CAMPUSES=SCHOOL.campuses;
const {makeCanvas,canvasTexture}=require('./textures');
module.exports=function buildScene(campus, renderer, scene, camera){
const isMobile=true;
const ALL_BUILDINGS=DATA.buildings.filter(b=>b.campus===campus.id).map(b=>({...b}));
const state={campusId:campus.id, groups:{}, buildingObjs:{}, labels:[], pickMeshes:[], flags:[], windowMats:[],lampMats:[],labelsOn:true};
"""
save('model.js',optimize(prefix+math+section(a,'const CAT_ORDER','const state')+section(a,'function mulberry32','/* ===== [S1]')+
     tex+b+c+"""
const group=buildCampus(campus);
group.visible=true;
return {group,state,updateLabels,showWalkingRoute};
};
"""))
