import { Module, BuildType, Compiler } from "../builder.js";

let module1 = new Module("main");
module1.addFiles("main.c");
module1.addOutPath("build/main");
module1.setBuildType(BuildType.EXE);

let module2 = new Module("main2");
module2.addSrcDir("sub");
module2.addOutPath("build/main2");
module2.setBuildType(BuildType.STATIC);

let module3 = new Module("main3");
module3.addSrcDir("sub2");
module3.addOutPath("build/main3");
module3.setBuildType(BuildType.EXE);

console.log(JSON.stringify(module1));
console.log(JSON.stringify(module2));
console.log(JSON.stringify(module3));

await Promise.all([module1.build(), module2.build(), module3.build()]);

console.log("Done");
