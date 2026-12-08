const assert=require('node:assert/strict');
const route=require('../js/travel-route.js');
const box={minX:-3,maxX:3,minZ:-4,maxZ:4};
for(const [start,end] of [
  [{x:0,z:-20},{x:0,z:20}],
  [{x:-20,z:0},{x:20,z:0}],
  [{x:20,z:20},{x:-20,z:-20}]
]){
  const path=route(start,end,box);
  assert(path.length>=2);assert.deepEqual(path.at(-1),end);
  let from=start;
  for(const to of path){
    for(let j=0;j<=100;j++){
      const x=from.x+(to.x-from.x)*j/100,z=from.z+(to.z-from.z)*j/100;
      assert(!(x>-7.99&&x<7.99&&z>-8.99&&z<8.99),'route crosses tower safety margin');
    }
    from=to;
  }
}
assert.equal(route({x:-20,z:-20},{x:-20,z:20},box).length,1);
assert.deepEqual(route({x:0,z:0},{x:1,z:1},null),[{x:1,z:1}]);
const exit=route({x:0,z:0},{x:20,z:20},box);
assert(exit[0].x===-8||exit[0].x===8||exit[0].z===-9||exit[0].z===9);
console.log('Flight route: crossing, reverse, diagonal, clear path and shell exit passed.');
