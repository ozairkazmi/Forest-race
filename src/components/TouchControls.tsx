import React, { useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Car,
  LogOut,
  Octagon,
  Volume2,
  Zap,
} from 'lucide-react';
import { TouchInputState } from './ForestViewport';

interface TouchControlsProps {
  touchInputRef: React.MutableRefObject<TouchInputState>;
  inVehicle?: boolean;
  nearRover?: boolean;
  onEnterExitVehicle?: () => void;
}

interface HoldButtonProps {
  label: string;
  ariaLabel: string;
  activeClass: string;
  idleClass: string;
  sizeClass?: string;
  onActiveChange: (active: boolean) => void;
  children: React.ReactNode;
}

const HoldButton: React.FC<HoldButtonProps> = ({
  label,
  ariaLabel,
  activeClass,
  idleClass,
  sizeClass = 'w-16 h-16',
  onActiveChange,
  children,
}) => {
  const [active, setActive] = useState(false);

  const release = () => {
    setActive(false);
    onActiveChange(false);
  };

  return (
    <button
      type="button"
      aria-label={ariaLabel}
      onPointerDown={(e) => {
        e.stopPropagation();
        try {
          e.currentTarget.setPointerCapture(e.pointerId);
        } catch {
          // ignore if capture unsupported
        }
        setActive(true);
        onActiveChange(true);
      }}
      onPointerUp={(e) => {
        e.stopPropagation();
        release();
      }}
      onPointerCancel={release}
      onLostPointerCapture={release}
      className={`${sizeClass} rounded-2xl border flex flex-col items-center justify-center gap-0.5 shadow-xl touch-none select-none transition-transform cursor-pointer ${
        active ? `${activeClass} scale-95` : idleClass
      }`}
    >
      {children}
      <span className="text-[11px] font-bold leading-none">{label}</span>
    </button>
  );
};

export const TouchControls: React.FC<TouchControlsProps> = ({
  touchInputRef,
  inVehicle = false,
  nearRover = false,
  onEnterExitVehicle,
}) => {
  const padRef = useRef<HTMLDivElement | null>(null);
  const [knobOffset, setKnobOffset] = useState({ x: 0, y: 0 });
  const activePointerId = useRef<number | null>(null);

  const maxRadius = 42;

  const updateStick = (clientX: number, clientY: number) => {
    const pad = padRef.current;
    if (!pad) return;
    const rect = pad.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    let dx = clientX - cx;
    let dy = clientY - cy;
    const dist = Math.hypot(dx, dy);
    if (dist > maxRadius) {
      dx = (dx / dist) * maxRadius;
      dy = (dy / dist) * maxRadius;
    }
    setKnobOffset({ x: dx, y: dy });
    touchInputRef.current.moveX = dx / maxRadius;
    touchInputRef.current.moveY = dy / maxRadius;
  };

  const resetStick = () => {
    activePointerId.current = null;
    setKnobOffset({ x: 0, y: 0 });
    touchInputRef.current.moveX = 0;
    touchInputRef.current.moveY = 0;
  };

  if (inVehicle) {
    // Dedicated GTA-style mobile driving controls:
    // Left thumb: Left / Right steering buttons + Exit / Horn shortcuts above
    // Right thumb: Brake + Reverse + Forward/Accelerate + Boost
    return (
      <div className="fixed inset-x-0 bottom-0 z-20 pointer-events-none flex items-end justify-between p-4 sm:p-6 gap-3">
        {/* Left Cluster: Dedicated Left & Right Steering + Utility Row */}
        <div className="pointer-events-auto flex flex-col items-start gap-2.5 touch-none select-none">
          <div className="flex items-center gap-2">
            <button
              type="button"
              aria-label="Exit Vehicle"
              onPointerDown={(e) => {
                e.stopPropagation();
                if (onEnterExitVehicle) onEnterExitVehicle();
                else touchInputRef.current.exitPressed = true;
              }}
              className="px-3.5 py-2 rounded-xl bg-emerald-500/90 hover:bg-emerald-400 border border-white/60 text-slate-950 text-xs font-bold flex items-center gap-1.5 shadow-lg active:scale-95 cursor-pointer"
            >
              <LogOut className="w-4 h-4" />
              <span>Exit</span>
            </button>

            <button
              type="button"
              aria-label="Horn"
              onPointerDown={(e) => {
                e.stopPropagation();
                touchInputRef.current.hornPressed = true;
              }}
              className="px-3 py-2 rounded-xl bg-black/60 border border-white/25 text-amber-300 text-xs font-semibold flex items-center gap-1 shadow-lg active:scale-95 cursor-pointer"
            >
              <Volume2 className="w-4 h-4" />
              <span>Horn</span>
            </button>
          </div>

          <div className="flex items-center gap-3">
            <HoldButton
              label="Left"
              ariaLabel="Steer Left"
              sizeClass="w-18 h-18 sm:w-20 sm:h-20"
              activeClass="bg-amber-500 border-amber-200 text-slate-950"
              idleClass="bg-black/58 border-white/25 text-white"
              onActiveChange={(v) => {
                touchInputRef.current.steerLeft = v;
              }}
            >
              <ArrowLeft className="w-7 h-7" />
            </HoldButton>

            <HoldButton
              label="Right"
              ariaLabel="Steer Right"
              sizeClass="w-18 h-18 sm:w-20 sm:h-20"
              activeClass="bg-amber-500 border-amber-200 text-slate-950"
              idleClass="bg-black/58 border-white/25 text-white"
              onActiveChange={(v) => {
                touchInputRef.current.steerRight = v;
              }}
            >
              <ArrowRight className="w-7 h-7" />
            </HoldButton>
          </div>
        </div>

        {/* Right Cluster: Brake, Reverse, Boost, Forward / Accelerate */}
        <div className="pointer-events-auto flex flex-col items-end gap-2.5 touch-none select-none">
          <div className="flex items-center gap-2.5">
            <HoldButton
              label="Boost"
              ariaLabel="Boost"
              sizeClass="w-15 h-14 sm:w-16 sm:h-15"
              activeClass="bg-amber-400 border-white text-slate-950"
              idleClass="bg-black/58 border-amber-400/40 text-amber-300"
              onActiveChange={(v) => {
                touchInputRef.current.sprint = v;
              }}
            >
              <Zap className="w-4 h-4" />
            </HoldButton>

            <HoldButton
              label="Brake"
              ariaLabel="Brake"
              sizeClass="w-17 h-15 sm:w-18 sm:h-16"
              activeClass="bg-rose-500 border-rose-200 text-white"
              idleClass="bg-rose-950/70 border-rose-400/45 text-rose-200"
              onActiveChange={(v) => {
                touchInputRef.current.brake = v;
              }}
            >
              <Octagon className="w-5 h-5" />
            </HoldButton>
          </div>

          <div className="flex items-end gap-3">
            <HoldButton
              label="Reverse"
              ariaLabel="Reverse / Backward"
              sizeClass="w-16 h-18 sm:w-18 sm:h-20"
              activeClass="bg-orange-500 border-orange-200 text-slate-950"
              idleClass="bg-black/58 border-white/25 text-slate-100"
              onActiveChange={(v) => {
                touchInputRef.current.reverse = v;
              }}
            >
              <ArrowDown className="w-6 h-6" />
            </HoldButton>

            <HoldButton
              label="Gas"
              ariaLabel="Forward / Accelerate"
              sizeClass="w-20 h-24 sm:w-22 sm:h-26"
              activeClass="bg-emerald-400 border-white text-slate-950"
              idleClass="bg-emerald-600/85 border-emerald-200/80 text-slate-950"
              onActiveChange={(v) => {
                touchInputRef.current.accelerate = v;
              }}
            >
              <ArrowUp className="w-8 h-8" />
            </HoldButton>
          </div>
        </div>
      </div>
    );
  }

  // On-foot mobile controls: Analog joystick + Sprint + Jump + Enter Rover button
  return (
    <div className="fixed inset-x-0 bottom-0 z-20 pointer-events-none flex items-end justify-between p-4 sm:p-6">
      {/* Virtual Analog Joystick */}
      <div
        ref={padRef}
        className="pointer-events-auto relative w-30 h-30 sm:w-32 sm:h-32 rounded-full bg-black/48 border border-white/25 flex items-center justify-center touch-none select-none"
        onPointerDown={(e) => {
          e.stopPropagation();
          try {
            e.currentTarget.setPointerCapture(e.pointerId);
          } catch {
            // ignore
          }
          activePointerId.current = e.pointerId;
          updateStick(e.clientX, e.clientY);
        }}
        onPointerMove={(e) => {
          if (activePointerId.current !== e.pointerId) return;
          updateStick(e.clientX, e.clientY);
        }}
        onPointerUp={(e) => {
          if (activePointerId.current !== e.pointerId) return;
          resetStick();
        }}
        onPointerCancel={resetStick}
        onLostPointerCapture={resetStick}
      >
        <div className="w-18 h-18 rounded-full border border-white/12" />
        <div
          className="absolute w-11 h-11 rounded-full bg-emerald-500/88 border-2 border-white/85 shadow-lg"
          style={{
            transform: `translate(${knobOffset.x}px, ${knobOffset.y}px)`,
          }}
        />
      </div>

      {/* Right Action Buttons */}
      <div className="pointer-events-auto flex flex-col items-end gap-2.5 touch-none select-none">
        {nearRover && (
          <button
            type="button"
            aria-label="Enter Forestry Rover"
            onPointerDown={(e) => {
              e.stopPropagation();
              if (onEnterExitVehicle) onEnterExitVehicle();
              else touchInputRef.current.exitPressed = true;
            }}
            className="px-4 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 border-2 border-white/80 text-slate-950 text-xs font-extrabold flex items-center gap-2 shadow-xl active:scale-95 cursor-pointer"
          >
            <Car className="w-4 h-4" />
            <span>Drive Rover</span>
          </button>
        )}

        <div className="flex items-center gap-3">
          <HoldButton
            label="Sprint"
            ariaLabel="Sprint"
            sizeClass="w-16 h-16"
            activeClass="bg-amber-500 border-amber-200 text-slate-950"
            idleClass="bg-black/52 border-white/25 text-white"
            onActiveChange={(v) => {
              touchInputRef.current.sprint = v;
            }}
          >
            <Zap className="w-5 h-5" />
          </HoldButton>

          <button
            type="button"
            aria-label="Jump"
            onPointerDown={(e) => {
              e.stopPropagation();
              touchInputRef.current.jumpPressed = true;
            }}
            className="w-18 h-18 rounded-2xl bg-emerald-500/88 hover:bg-emerald-400 border-2 border-white/75 text-slate-950 flex flex-col items-center justify-center gap-0.5 shadow-xl active:scale-95 cursor-pointer"
          >
            <ArrowUp className="w-6 h-6" />
            <span className="text-[11px] font-bold">Jump</span>
          </button>
        </div>
      </div>
    </div>
  );
};
