import { useEffect, useRef, useState, type PointerEvent } from 'react';
import { Button } from '@project/components/ui/button';
import { RotateCcw } from 'lucide-react';

type Props = { label: string; value?: string; onChange: (dataUrl: string) => void };
export function SignaturePad({ label, value, onChange }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const drawing = useRef(false);
  const [hasSignature, setHasSignature] = useState(Boolean(value));
  useEffect(() => { const canvas = canvasRef.current; if (!canvas) return; canvas.width = 1000; canvas.height = 240; const ctx = canvas.getContext('2d'); if (!ctx) return; ctx.lineWidth = 4; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.strokeStyle = '#1f2937'; if (value) { const image = new Image(); image.onload = () => ctx.drawImage(image, 0, 0, canvas.width, canvas.height); image.src = value; } else ctx.clearRect(0, 0, canvas.width, canvas.height); setHasSignature(Boolean(value)); }, [value]);
  const point = (event: PointerEvent<HTMLCanvasElement>) => { const rect = event.currentTarget.getBoundingClientRect(); return { x: (event.clientX - rect.left) * 1000 / rect.width, y: (event.clientY - rect.top) * 240 / rect.height }; };
  const start = (event: PointerEvent<HTMLCanvasElement>) => { event.preventDefault(); event.currentTarget.setPointerCapture(event.pointerId); drawing.current = true; const ctx = event.currentTarget.getContext('2d'); const p = point(event); ctx?.beginPath(); ctx?.moveTo(p.x, p.y); };
  const move = (event: PointerEvent<HTMLCanvasElement>) => { if (!drawing.current) return; event.preventDefault(); const ctx = event.currentTarget.getContext('2d'); const p = point(event); ctx?.lineTo(p.x, p.y); ctx?.stroke(); setHasSignature(true); };
  const finish = () => { if (!drawing.current) return; drawing.current = false; const canvas = canvasRef.current; if (canvas) onChange(canvas.toDataURL('image/png')); };
  const clear = () => { const canvas = canvasRef.current; if (!canvas) return; canvas.getContext('2d')?.clearRect(0, 0, canvas.width, canvas.height); setHasSignature(false); onChange(''); };
  return <div className="space-y-2"><div className="flex items-center justify-between gap-2"><p className="text-sm font-semibold">{label}</p><Button type="button" variant="ghost" size="sm" onClick={clear} disabled={!hasSignature}><RotateCcw className="mr-1 h-3.5 w-3.5"/>Clear</Button></div><div className="overflow-hidden rounded-xl border-2 border-dashed bg-white"><canvas ref={canvasRef} aria-label={`${label} signature area`} role="img" className="h-28 w-full touch-none cursor-crosshair sm:h-32" onPointerDown={start} onPointerMove={move} onPointerUp={finish} onPointerCancel={finish}/></div><p className="text-xs text-muted-foreground">Sign with your finger, stylus, or mouse.</p></div>;
}
