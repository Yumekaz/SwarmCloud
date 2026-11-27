;; SwarmCloud Mandelbrot tile. stdin is a 48-byte little-endian header:
;;   x, y, tile width, tile height, iteration cap (u32), tile edge (u32),
;;   first real, first imaginary, step (f64; total 48 bytes).
;; stdout is width * height unsigned 16-bit escape counts, row-major.
(module
  (import "wasi_snapshot_preview1" "fd_read" (func $read (param i32 i32 i32 i32) (result i32)))
  (import "wasi_snapshot_preview1" "fd_write" (func $write (param i32 i32 i32 i32) (result i32)))
  (import "wasi_snapshot_preview1" "proc_exit" (func $exit (param i32)))
  (memory (export "memory") 1 1)

  (func $escape (param $cx f64) (param $cy f64) (param $limit i32) (result i32)
    (local $zr f64) (local $zi f64) (local $rr f64) (local $ii f64) (local $n i32)
    (loop $orbit
      (local.set $rr (f64.mul (local.get $zr) (local.get $zr)))
      (local.set $ii (f64.mul (local.get $zi) (local.get $zi)))
      (if (f64.gt (f64.add (local.get $rr) (local.get $ii)) (f64.const 4))
        (then (return (local.get $n))))
      (local.set $zi (f64.add (f64.mul (f64.mul (f64.const 2) (local.get $zr)) (local.get $zi)) (local.get $cy)))
      (local.set $zr (f64.add (f64.sub (local.get $rr) (local.get $ii)) (local.get $cx)))
      (local.set $n (i32.add (local.get $n) (i32.const 1)))
      (br_if $orbit (i32.lt_u (local.get $n) (local.get $limit))))
    (local.get $limit))

  (func (export "_start")
    (local $w i32) (local $h i32) (local $cap i32)
    (local $x0 i32) (local $y0 i32) (local $x i32) (local $y i32)
    (local $re f64) (local $im f64) (local $step f64) (local $cy f64)
    (local $out i32)
    (i32.store (i32.const 0) (i32.const 16))
    (i32.store (i32.const 4) (i32.const 48))
    (if (i32.or
          (call $read (i32.const 0) (i32.const 0) (i32.const 1) (i32.const 8))
          (i32.ne (i32.load (i32.const 8)) (i32.const 48)))
      (then (call $exit (i32.const 2)) (return)))
    (local.set $x0 (i32.load (i32.const 16)))
    (local.set $y0 (i32.load (i32.const 20)))
    (local.set $w (i32.load (i32.const 24)))
    (local.set $h (i32.load (i32.const 28)))
    (local.set $cap (i32.load (i32.const 32)))
    (local.set $re (f64.load (i32.const 40)))
    (local.set $im (f64.load (i32.const 48)))
    (local.set $step (f64.load (i32.const 56)))
    (if (i32.or
          (i32.or (i32.gt_u (i32.sub (local.get $w) (i32.const 1)) (i32.const 127))
                  (i32.gt_u (i32.sub (local.get $h) (i32.const 1)) (i32.const 127)))
          (i32.gt_u (i32.sub (local.get $cap) (i32.const 1)) (i32.const 1199)))
      (then (call $exit (i32.const 2)) (return)))
    (local.set $out (i32.const 128))
    (loop $row
      (local.set $cy (f64.add (local.get $im)
        (f64.mul (f64.add (f64.convert_i32_u (i32.add (local.get $y0) (local.get $y))) (f64.const 0.5)) (local.get $step))))
      (local.set $x (i32.const 0))
      (loop $col
        (i32.store16 (local.get $out)
          (call $escape
            (f64.add (local.get $re)
              (f64.mul (f64.add (f64.convert_i32_u (i32.add (local.get $x0) (local.get $x))) (f64.const 0.5)) (local.get $step)))
            (local.get $cy) (local.get $cap)))
        (local.set $out (i32.add (local.get $out) (i32.const 2)))
        (local.set $x (i32.add (local.get $x) (i32.const 1)))
        (br_if $col (i32.lt_u (local.get $x) (local.get $w))))
      (local.set $y (i32.add (local.get $y) (i32.const 1)))
      (br_if $row (i32.lt_u (local.get $y) (local.get $h))))
    (i32.store (i32.const 0) (i32.const 128))
    (i32.store (i32.const 4) (i32.sub (local.get $out) (i32.const 128)))
    (if (i32.or
          (call $write (i32.const 1) (i32.const 0) (i32.const 1) (i32.const 8))
          (i32.ne (i32.load (i32.const 8)) (i32.load (i32.const 4))))
      (then (call $exit (i32.const 3))))))
