fn main() {
    // Vite replaces hashed assets. Track the directory as well as individual files.
    println!("cargo:rerun-if-changed=build.rs");
    if std::env::var_os("CARGO_FEATURE_DASHBOARD").is_some() {
        println!("cargo:rerun-if-changed=../dist");
    }
}
