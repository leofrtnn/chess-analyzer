/** Light display for computers without a usable graphics card: no animation, gradient or shadow. */
export type LiteChoice = 'auto' | 'on' | 'off';

export const liteChoice = (): LiteChoice => { try { const v = localStorage.getItem('lite'); return v === 'on' || v === 'off' ? v : 'auto'; } catch { return 'auto'; } };

/** True when the browser draws without hardware acceleration (or will not say it has any). */
function softwareRendering(): boolean {
  try {
    const gl = document.createElement('canvas').getContext('webgl', { failIfMajorPerformanceCaveat: true });
    if (!gl) return true;
    const info = gl.getExtension('WEBGL_debug_renderer_info');
    const renderer = String(info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER));
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /swiftshader|llvmpipe|software|basic render/i.test(renderer);
  } catch { return true; }
}

let software: boolean | undefined;
export function applyLite(choice: LiteChoice = liteChoice()) {
  try { localStorage.setItem('lite', choice); } catch { /* ignore */ }
  const on = choice === 'on' || (choice === 'auto' && (software ??= softwareRendering()));
  document.documentElement.classList.toggle('lite', on);
}
