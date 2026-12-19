import React, { useEffect, useRef } from 'react';

export function Animated3DBackground() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let animationFrameId: number;
    let width = (canvas.width = window.innerWidth);
    let height = (canvas.height = window.innerHeight);

    function handleResize() {
      if (!canvas) return;
      width = canvas.width = window.innerWidth;
      height = canvas.height = window.innerHeight;
    }

    window.addEventListener('resize', handleResize);

    // 3D Particles setup
    const particleCount = 120;
    const particles: Array<{
      x: number;
      y: number;
      z: number;
      ox: number;
      oy: number;
      oz: number;
      size: number;
      color: string;
    }> = [];

    const colors = ['#0d9488', '#14b8a6', '#06b6d4', '#2dd4bf', '#38bdf8'];

    for (let i = 0; i < particleCount; i++) {
      const u = Math.random();
      const v = Math.random();
      const theta = u * 2.0 * Math.PI;
      const phi = Math.acos(2.0 * v - 1.0);
      const r = 250 + Math.random() * 200;

      const x = r * Math.sin(phi) * Math.cos(theta);
      const y = r * Math.sin(phi) * Math.sin(theta);
      const z = r * Math.cos(phi);

      particles.push({
        x,
        y,
        z,
        ox: x,
        oy: y,
        oz: z,
        size: 1.5 + Math.random() * 2.5,
        color: colors[Math.floor(Math.random() * colors.length)],
      });
    }

    let angleX = 0;
    let angleY = 0;
    let mouseX = 0;
    let mouseY = 0;

    function handleMouseMove(e: MouseEvent) {
      mouseX = (e.clientX - width / 2) * 0.0003;
      mouseY = (e.clientY - height / 2) * 0.0003;
    }

    window.addEventListener('mousemove', handleMouseMove);

    const focalLength = 450;

    function render() {
      if (!ctx) return;
      ctx.clearRect(0, 0, width, height);

      // Background subtle gradient
      const bgGrad = ctx.createLinearGradient(0, 0, width, height);
      bgGrad.addColorStop(0, '#042f2e'); // dark teal
      bgGrad.addColorStop(0.5, '#020617'); // slate 950
      bgGrad.addColorStop(1, '#082f49'); // dark cyan
      ctx.fillStyle = bgGrad;
      ctx.fillRect(0, 0, width, height);

      angleX += 0.002 + mouseY;
      angleY += 0.003 + mouseX;

      const cosX = Math.cos(angleX);
      const sinX = Math.sin(angleX);
      const cosY = Math.cos(angleY);
      const sinY = Math.sin(angleY);

      // Project and store 2D coordinates
      const projected = particles.map((p) => {
        // Rotate around Y axis
        const x1 = p.ox * cosY - p.oz * sinY;
        const z1 = p.oz * cosY + p.ox * sinY;

        // Rotate around X axis
        const y2 = p.oy * cosX - z1 * sinX;
        const z2 = z1 * cosX + p.oy * sinX;

        const distance = z2 + focalLength;
        const scale = focalLength / Math.max(1, distance);

        const x2 = width / 2 + x1 * scale;
        const y3 = height / 2 + y2 * scale;

        return {
          x: x2,
          y: y3,
          z: z2,
          scale,
          color: p.color,
          size: p.size * scale,
        };
      });

      // Draw connecting lines for nearby particles
      ctx.lineWidth = 0.6;
      for (let i = 0; i < projected.length; i++) {
        for (let j = i + 1; j < projected.length; j++) {
          const dx = projected[i].x - projected[j].x;
          const dy = projected[i].y - projected[j].y;
          const dist = Math.sqrt(dx * dx + dy * dy);

          if (dist < 110) {
            const alpha = (1 - dist / 110) * 0.35;
            ctx.strokeStyle = `rgba(45, 212, 191, ${alpha})`;
            ctx.beginPath();
            ctx.moveTo(projected[i].x, projected[i].y);
            ctx.lineTo(projected[j].x, projected[j].y);
            ctx.stroke();
          }
        }
      }

      // Draw particles (nodes)
      projected.forEach((p) => {
        if (!ctx) return;
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(p.x, p.y, Math.max(0.5, p.size), 0, Math.PI * 2);
        ctx.fill();

        // Glow
        if (p.size > 2) {
          ctx.shadowBlur = 10;
          ctx.shadowColor = p.color;
          ctx.fill();
          ctx.shadowBlur = 0;
        }
      });

      animationFrameId = requestAnimationFrame(render);
    }

    render();

    return () => {
      window.removeEventListener('resize', handleResize);
      window.removeEventListener('mousemove', handleMouseMove);
      cancelAnimationFrame(animationFrameId);
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      className="absolute inset-0 z-0 w-full h-full pointer-events-none"
    />
  );
}
