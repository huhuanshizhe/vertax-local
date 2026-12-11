// Always GUI subsystem on Windows so OS launches via vertax:// (and normal
 // shortcuts) do not flash a console window. Debug builds previously omitted
 // this attribute, so deep-link cold starts showed a black cmd titled vertax.exe.
#![cfg_attr(target_os = "windows", windows_subsystem = "windows")]

fn main() {
    vertax_lib::run();
}
