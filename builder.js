const { spawn } = require("child_process");
const fs = require("fs");
const path = require("path");
const { performance } = require("perf_hooks");

function runCmd(...commandArgs) {
  if (commandArgs.length === 0) {
    throw new Error("commandArgs must be a non-empty array");
  }

  return new Promise((resolve, reject) => {
    const [command, ...args] = commandArgs;
    const child = spawn(command, args, { shell: "cmd.exe" });

    let output = "";
    let errorOutput = "";

    child.stdout.on("data", (data) => {
      output += data.toString();
    });

    child.stderr.on("data", (data) => {
      errorOutput += data.toString();
    });

    child.on("close", (code) => {
      if (code !== 0) {
        reject(new Error(`Error (${code}): ${errorOutput || output}`));
      } else {
        resolve(output);
      }
    });
  });
}

const BuildType = Object.freeze({
  EXE: "EXE",
  STATIC: "STATIC",
  DYNAMIC: "DYNAMIC",
  OBJECT: "OBJECT",
});

// cl == MSVC
const Compiler = Object.freeze({
  clang: "clang",
  cl: "cl",
  gcc: "gcc",
});

function determineCompiler() {
  if (process.platform == "win32") {
    try {
      runCmd("clang", "-v");
      return Compiler.clang;
    } catch {}
    try {
      runCmd("cl", "-v");
      return Compiler.cl;
    } catch {}
  }
}

function getExeExt() {
  if (process.platform == "win32") {
    return ".exe";
  }
  return "";
}

function getStaticLibExt() {
  if (process.platform == "win32") {
    return ".lib";
  }
  return ".a";
}

function getDynLibExt() {
  if (process.platform == "win32") {
    return ".dll";
  } else if (process.platform == "linux") {
    return ".so";
  } else if (process.platform == "darwin") {
    return ".dylib";
  }
}

function getLibPrefix(compiler) {
  if (compiler == Compiler.clang || compiler == compiler.gcc) {
    return "-l";
  }
  return "";
}

function getDefPrefix(compiler) {
  if (compiler == Compiler.clang || compiler == compiler.gcc) {
    return "-D";
  }
  return "/D";
}

function getIncludePathPrefix(compiler) {
  if (compiler == Compiler.clang || compiler == compiler.gcc) {
    return "-I";
  }
  return "/I";
}

function getLibPathPrefix(compiler) {
  if (compiler == Compiler.clang || compiler == compiler.gcc) {
    return "-L";
  }
  return "/LIBPATH:";
}

function getLinkerArg(compiler) {
  if (compiler == Compiler.cl) {
    return "/link";
  }
  return "";
}

function getOutPathPrefix(compiler) {
  if (compiler == Compiler.cl) {
    return "/OUT:";
  }
  return "-o";
}

function getOutSuffix(type) {
  if (type == BuildType.EXE) {
    return getExeExt();
  } else if (type == BuildType.STATIC) {
    return getStaticLibExt();
  } else if (this.type == BuildType.DYNAMIC) {
    return getDynLibExt();
  } else if (this.type == BuildType.OBJECT) {
    return ".o";
  }
}

const OptimizeLevel = Object.freeze({
  Debug: "Debug",
  O1: "O1",
  O2: "O2",
  O3: "O3",
  Os: "Os",
});

function fromOptimizeToString(level, compiler) {
  if (level == OptimizeLevel.Debug) {
    if (compiler == Compiler.clang || compiler == Compiler.gcc) {
      return "-g";
    } else {
      return "/Od";
    }
  }
}

function getAdditionalFlags(type, compiler, outPath) {
  let res = "";

  if (compiler === Compiler.clang) {
    if (type == BuildType.STATIC) {
      return " -fuse-ld=llvm-lib";
    } else if (type == BuildType.DYNAMIC) {
      return " -shared" + " -Wl,/implib:" + outPath + "dll.lib";
    }
  } else if (compiler === Compiler.cl) {
    if (type === BuildType.STATIC) {
      return "";
    } else if (type === BuildType.DYNAMIC) {
      return "/LD /Fe" + outPath;
    }
  }

  return res;
}

class Module {
  constructor(name) {
    this.name = name;
    this.files = [];
    this.outPath = name;
    this.type = BuildType.EXE;
    this.libs = [];
    this.libPaths = [];
    this.includePaths = [];
    this.defs = [];
    this.sensArgs = false;
    this.compiler = Compiler.clang;
  }

  addFiles(...files) {
    this.files = files;
  }

  addSrcDir(dir) {
    let results = [];

    function scanDir(currentDir) {
      const entries = fs.readdirSync(currentDir, { withFileTypes: true });

      for (const entry of entries) {
        const fullPath = path.join(currentDir, entry.name);
        if (entry.isDirectory()) {
          scanDir(fullPath); // Recurse into subdirectory
        } else if (entry.isFile() && entry.name.endsWith(".c")) {
          results.push(fullPath);
        }
      }
    }

    scanDir(dir);
    this.files = results;
  }

  addOutPath(path) {
    this.outPath = path;
  }

  // type = BuildType.EXE || BuildType.STATIC || BuildType.Dynamic
  setBuildType(type) {
    this.type = type;
  }

  addLibrary(lib) {
    this.libs.push(lib);
  }

  addLibs(...libs) {
    for (const lib of libs) {
      this.addLibrary(lib);
    }
  }

  addLibraryPath(path) {
    this.libPaths.push(path);
  }

  addIncludePath(path) {
    this.includePaths.push(path);
  }

  addDefines(...defs) {
    this.defs = defs;
  }

  setCompiler(compiler) {
    this.compiler = compiler;
  }

  // Example usage with async/await:
  async build() {
    let compiler = this.compiler;
    if (compiler == "") {
      compiler = determineCompiler();
    }

    const defPrefix = getDefPrefix(compiler);
    const includePathPrefix = getIncludePathPrefix(compiler);
    const libPathPrefix = getLibPathPrefix(compiler);
    const libPrefix = getLibPrefix(compiler);

    const linkerArg = getLinkerArg(compiler);
    const outPathPrefix = getOutPathPrefix(compiler);

    let defs = "";
    for (const def of this.defs) {
      defs += " " + defPrefix + def;
    }

    const filesStr = this.files.join(" ");

    let additionalOut = getAdditionalFlags(
      this.type,
      this.compiler,
      this.outPath,
    );

    let outExt = getOutSuffix(this.type);

    const outArg =
      " " + outPathPrefix + " " + this.outPath + outExt + " " + additionalOut;

    let libsPaths = "";
    for (const path of this.libPaths) {
      libsPaths += " " + libPathPrefix + path;
    }

    let incPaths = "";
    for (const path of this.includePaths) {
      incPaths += " " + includePathPrefix + path;
    }

    let libs = "";
    for (const lib of this.libs) {
      libs += " " + libPrefix + lib;
    }

    const startTime = performance.now();
    return runCmd(
      compiler,
      defs,
      filesStr,
      outArg,
      libs,
      incPaths,
      // keep last for windows /link command
      linkerArg,
      libsPaths,
    )
      .then((res) => {
        if (res !== "") console.log(res);

        const endTime = performance.now();
        const elapsedTime = new Date(endTime - startTime);
        console.log(
          `${this.name} build duration: ${elapsedTime.getSeconds()}.${elapsedTime.getMilliseconds()}s`,
        );
      })
      .catch((err) => console.log(err.message));
  }

  addSensibleArgs() {
    this.sensArgs = true;
  }
}

module.exports = { Module, BuildType, Compiler };
