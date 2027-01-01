# Bundled WebAssembly notices

The two binaries contain Rust library paths for compiler revision [20ddd017](https://github.com/rust-lang/rust/tree/20ddd01716a87c0fcf06ae4752d85a4abc15bcdf) (1.100.1). Rust core, alloc, std and panic_abort use MIT OR Apache-2.0. See [MIT](notices/rust-MIT.txt) and [Apache](notices/rust-APACHE.txt). The compiler_builtins 0.1.160 [license terms](notices/compiler-builtins.txt) include MIT and Apache-2.0 with LLVM exception.

- **edit.wasm** uses this plugin's Rust code and Sculta Vec3 under [MIT](core/LICENSE). No third-party Cargo dependencies. The allocator dlmalloc is visible in the binary.
- **sculta.wasm** and the JS adapter come from [Sculta](https://github.com/wrong-nebula/sculta/tree/b7079ac750f59270f8466f65af9dbf2e28db71de), including sculta-wasm, sculta-core and sculta-lang 0.6.0 under [MIT](engine/LICENSE). The allocator and hashbrown are visible in the binary.

The inventory uses the upstream locked default Wasm build and Rust library lockfile. The binaries are stripped, so this is a conservative source inventory, not a claim that every listed crate retained machine code. Host procedural macros are included for completeness. Optional native JPEG build tools are disabled. Registry license texts were copied from archives checked against their locked SHA-256 values. Where offered, the MIT option is used.

| Crate | Role | License | Text |
| --- | --- | --- | --- |
| itoa-1.0.19 | Sculta dependency | MIT OR Apache-2.0 | [LICENSE-MIT](notices/itoa-1.0.19-LICENSE-MIT.txt) |
| memchr-2.8.3 | Sculta dependency | Unlicense OR MIT | [LICENSE-MIT](notices/memchr-2.8.3-LICENSE-MIT.txt) |
| proc-macro2-1.0.107 | Host macro | MIT OR Apache-2.0 | [LICENSE-MIT](notices/proc-macro2-1.0.107-LICENSE-MIT.txt) |
| quote-1.0.47 | Host macro | MIT OR Apache-2.0 | [LICENSE-MIT](notices/quote-1.0.47-LICENSE-MIT.txt) |
| serde-1.0.229 | Sculta dependency | MIT OR Apache-2.0 | [LICENSE-MIT](notices/serde-1.0.229-LICENSE-MIT.txt) |
| serde_core-1.0.229 | Sculta dependency | MIT OR Apache-2.0 | [LICENSE-MIT](notices/serde_core-1.0.229-LICENSE-MIT.txt) |
| serde_derive-1.0.229 | Host macro | MIT OR Apache-2.0 | [LICENSE-MIT](notices/serde_derive-1.0.229-LICENSE-MIT.txt) |
| serde_json-1.0.157 | Sculta dependency | MIT OR Apache-2.0 | [LICENSE-MIT](notices/serde_json-1.0.157-LICENSE-MIT.txt) |
| smallvec-1.16.6 | Sculta dependency | MIT OR Apache-2.0 | [LICENSE-MIT](notices/smallvec-1.16.6-LICENSE-MIT.txt) |
| syn-3.0.10 | Host macro | MIT OR Apache-2.0 | [LICENSE-MIT](notices/syn-3.0.10-LICENSE-MIT.txt) |
| thiserror-2.0.21 | Sculta dependency | MIT OR Apache-2.0 | [LICENSE-MIT](notices/thiserror-2.0.21-LICENSE-MIT.txt) |
| thiserror-impl-2.0.21 | Host macro | MIT OR Apache-2.0 | [LICENSE-MIT](notices/thiserror-impl-2.0.21-LICENSE-MIT.txt) |
| unicode-ident-1.0.27 | Host macro | (MIT OR Apache-2.0) AND Unicode-3.0 | [LICENSE-MIT](notices/unicode-ident-1.0.27-LICENSE-MIT.txt), [LICENSE-UNICODE](notices/unicode-ident-1.0.27-LICENSE-UNICODE.txt) |
| zmij-1.0.23 | Sculta dependency | MIT | [LICENSE-MIT](notices/zmij-1.0.23-LICENSE-MIT.txt) |
| dlmalloc-0.2.14 | Rust runtime | MIT/Apache-2.0 | [LICENSE-MIT](notices/dlmalloc-0.2.14-LICENSE-MIT.txt) |
| hashbrown-0.17.1 | Rust runtime | MIT OR Apache-2.0 | [LICENSE-MIT](notices/hashbrown-0.17.1-LICENSE-MIT.txt) |
| cfg-if-1.0.4 | Rust runtime | MIT OR Apache-2.0 | [LICENSE-MIT](notices/cfg-if-1.0.4-LICENSE-MIT.txt) |
| rustc-demangle-0.1.28 | Rust runtime | MIT/Apache-2.0 | [LICENSE-MIT](notices/rustc-demangle-0.1.28-LICENSE-MIT.txt) |
