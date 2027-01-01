// One Wasm instance per viewport. All pointers refer to buffers owned here.
// The caller reacquires views after topology changes (memory can grow).
mod math;
use math::Vec3;
use std::{cell::RefCell, collections::BTreeMap};
#[derive(Default)]
struct Edit {
    points: Vec<[f64; 3]>,
    // Polygons packed as [length, index ...]. Selected faces have the high bit set.
    polygons: Vec<u32>,
    start: Vec<[f64; 3]>,
    weights: Vec<f64>,
    inward: Vec<Vec3>,
}
const FLAG: u32 = 1 << 31;
impl Edit {
    fn rim(&mut self) -> bool {
        let mut edges = BTreeMap::new();
        let mut i = 0;
        while i < self.polygons.len() {
            let tag = self.polygons[i];
            let n = (tag & !FLAG) as usize;
            let f = &self.polygons[i + 1..i + 1 + n];
            if tag & FLAG != 0 {
                let p = |j: usize| Vec3::from_array(self.points[f[j] as usize]);
                let normal = (1..n - 1)
                    .fold(Vec3::ZERO, |s, j| s + (p(j) - p(0)).cross(p(j + 1) - p(0)))
                    .normalized();
                for j in 0..n {
                    let k = (j + 1) % n;
                    let (a, b) = (f[j], f[k]);
                    edges
                        .entry((a.min(b), a.max(b)))
                        .and_modify(|e| *e = None)
                        .or_insert(Some((a, b, normal.cross(p(k) - p(j)).normalized())));
                }
            }
            i += n + 1;
        }
        let mut dup = BTreeMap::new();
        self.inward = vec![Vec3::ZERO; self.points.len()];
        let mut sides = vec![];
        for (a, b, d) in edges.into_values().flatten() {
            for q in [a, b] {
                let idx = *dup.entry(q).or_insert_with(|| {
                    self.points.push(self.points[q as usize]);
                    self.inward.push(Vec3::ZERO);
                    self.points.len() - 1
                });
                let prev = self.inward[idx];
                self.inward[idx] = (prev + d) / (1. + prev.dot(d)).max(0.3);
            }
            sides.extend([4, a, b, dup[&b] as u32, dup[&a] as u32]);
        }
        if sides.is_empty() {
            return false;
        }
        i = 0;
        while i < self.polygons.len() {
            let tag = self.polygons[i];
            let n = (tag & !FLAG) as usize;
            if tag & FLAG != 0 {
                self.polygons[i] = n as u32;
                for v in &mut self.polygons[i + 1..i + 1 + n] {
                    if let Some(&j) = dup.get(v) {
                        *v = j as u32
                    }
                }
            }
            i += n + 1;
        }
        self.polygons.extend(sides);
        true
    }
    fn transform(&mut self, op: u32, p: Vec3, v: Vec3, k: f64, axis: i32, side: f64) {
        for (i, &original) in self.start.iter().enumerate() {
            let w = self.weights[i];
            if w == 0. {
                continue;
            }
            let mut a = Vec3::from_array(original);
            let reflect = side * a.x < 0.;
            if reflect {
                a.x = -a.x
            }
            let q = a - p;
            let mut b = match op {
                1 => {
                    let (s, c) = (k * w).sin_cos();
                    p + q * c + v.cross(q) * s + v * (v.dot(q) * (1. - c))
                }
                2 => {
                    let mut t = a.to_array();
                    for j in 0..3 {
                        if axis < 0 || axis == j as i32 {
                            t[j] += q.to_array()[j] * (k - 1.) * w
                        }
                    }
                    Vec3::from_array(t)
                }
                3 => Vec3::from_array(original) + self.inward[i] * k,
                _ => a + v * w,
            };
            if reflect && op != 3 {
                b.x = -b.x
            }
            if side != 0. && a.x.abs() < 0.01 {
                b.x = 0.
            }
            self.points[i] = b.to_array();
        }
    }
}
thread_local! {static EDIT:RefCell<Edit>=RefCell::default();}
#[no_mangle]
pub fn prepare(n: usize, len: usize) {
    EDIT.with_borrow_mut(|e| {
        e.points.resize(n, [0.; 3]);
        e.polygons.resize(len, 0)
    })
}
#[no_mangle]
pub fn points() -> *mut [f64; 3] {
    EDIT.with_borrow_mut(|e| e.points.as_mut_ptr())
}
#[no_mangle]
pub fn polygons() -> *mut u32 {
    EDIT.with_borrow_mut(|e| e.polygons.as_mut_ptr())
}
#[no_mangle]
pub fn length() -> usize {
    EDIT.with_borrow(|e| e.polygons.len())
}
#[no_mangle]
pub fn begin(border: bool) -> usize {
    EDIT.with_borrow_mut(|e| {
        if border && !e.rim() {
            return 0;
        }
        e.start.clone_from(&e.points);
        e.weights.resize(e.points.len(), 0.);
        e.points.len()
    })
}
#[no_mangle]
pub fn weights() -> *mut f64 {
    EDIT.with_borrow_mut(|e| e.weights.as_mut_ptr())
}
#[no_mangle]
pub fn drag(op: u32, x: f64, y: f64, z: f64, a: f64, b: f64, c: f64, k: f64, axis: i32, side: f64) {
    EDIT.with_borrow_mut(|e| e.transform(op, Vec3::new(x, y, z), Vec3::new(a, b, c), k, axis, side))
}
#[test]
fn adjacent_quads_share_wall_endpoints() {
    let mut e = Edit {
        points: vec![
            [0., 0., 0.],
            [1., 0., 0.],
            [2., 0., 0.],
            [0., 1., 0.],
            [1., 1., 0.],
            [2., 1., 0.],
        ],
        polygons: vec![4 | FLAG, 0, 1, 4, 3, 4 | FLAG, 1, 2, 5, 4],
        ..Edit::default()
    };
    assert!(e.rim());
    assert_eq!(e.points.len(), 12);
    assert_eq!(e.polygons.len(), 40);
    assert_eq!(e.polygons[2], e.polygons[6]);
    e.start = e.points.clone();
    e.weights = vec![1.; 12];
    e.weights[..6].fill(0.);
    for z in [2., -1., 0.] {
        e.transform(0, Vec3::ZERO, Vec3::Z * z, 0., -1, 0.);
        assert_eq!(e.points[0][2], 0.);
        assert_eq!(e.points[6][2], z);
    }
    e.transform(3, Vec3::ZERO, Vec3::ZERO, 0.2, -1, 0.);
    assert_eq!(e.points[e.polygons[1] as usize], [0.2, 0.2, 0.]);
}
