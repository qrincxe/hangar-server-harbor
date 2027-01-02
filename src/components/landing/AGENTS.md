# Landing page 3D island

- The landing page's 3D island is plain three.js (no React Three Fiber) in `src/components/landing/`, loaded lazily behind ClientOnly, with block textures painted in code (`voxel-data.ts`) and the world drawn as one face-culled mesh per rebuild. Read the `3d-game` skill before changing its rendering. Why: it must work on an offline self-hosted panel, and three.js flicker or lag has causes the obvious fix misses.
