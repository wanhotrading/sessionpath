const {buildSync}=require('esbuild');
buildSync({entryPoints:['main.js'],bundle:true,minify:true,outfile:'../../docs/world/world.js'});
