import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'; // Will use if needed, else construct geometry
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

document.addEventListener('DOMContentLoaded', () => {

    // UI Elements
    const dropZone = document.getElementById('drop-zone');
    const fileInput = document.getElementById('file-input');
    const btnGenerate = document.getElementById('btn-generate');
    const btnDownload = document.getElementById('btn-download');
    const emptyState = document.getElementById('empty-state');
    const viewerContainer = document.getElementById('viewer-container');
    const loadingOverlay = document.getElementById('loading-overlay');
    const loadingText = document.getElementById('loading-text');
    const colorControls = document.getElementById('color-controls');
    const generatedPrompt = document.getElementById('generated-prompt');
    const swatches = document.querySelectorAll('.color-swatch');
    const customColorInput = document.getElementById('custom-color');

    // State
    let selectedFile = null;
    let mainModelMaterial = null; // Hold reference to material to change color
    let scene, camera, renderer, controls, currentMesh;

    function evaluateButtonState() {
        if (selectedFile) {
            btnGenerate.disabled = false;
            btnGenerate.innerText = "Start generating";
        } else {
            btnGenerate.disabled = true;
            btnGenerate.innerText = "Start generating";
        }
    }

    // Setup Drag & Drop
    dropZone.addEventListener('click', () => fileInput.click());
    dropZone.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fileInput.click(); }
    });

    dropZone.addEventListener('dragover', (e) => {
        e.preventDefault();
        dropZone.classList.add('dragover');
    });

    dropZone.addEventListener('dragleave', () => dropZone.classList.remove('dragover'));

    dropZone.addEventListener('drop', (e) => {
        e.preventDefault();
        dropZone.classList.remove('dragover');
        if (e.dataTransfer.files.length) {
            handleFile(e.dataTransfer.files[0]);
        }
    });

    fileInput.addEventListener('change', (e) => {
        if (e.target.files.length) {
            handleFile(e.target.files[0]);
        }
    });

    function handleFile(file) {
        selectedFile = file;
        dropZone.innerHTML = `
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><path d="m5 12 5 5 9-10"/></svg>
            <h3></h3>
            <p>Ready. Click to choose a different file.</p>
        `;
        dropZone.querySelector('h3').textContent = file.name;
        dropZone.appendChild(fileInput); // keep the input inside the zone
        dropZone.classList.add('has-file');
        btnGenerate.disabled = false;
        btnGenerate.innerText = "Start generating";
    }

    // Handle generation click
    btnGenerate.addEventListener('click', async () => {
        if (!selectedFile) return;

        // UI transitions
        emptyState.style.display = 'none';
        viewerContainer.style.display = 'block';
        loadingOverlay.style.display = 'flex';
        btnGenerate.disabled = true;
        if (btnDownload) {
            btnDownload.disabled = true;
            btnDownload.dataset.ready = "false";
            btnDownload.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><path d="M12 4v12m0 0-4-4m4 4 4-4"/><path d="M5 20h14"/></svg><span>Download .glb</span>`;
        }
        colorControls.style.display = 'none';

        loadingOverlay.classList.remove('is-error');
        loadingText.innerText = "Reconstructing with Hunyuan3D. This can take up to a minute.";
        if (window.showToast) window.showToast("Initiating image-to-3D neural extraction...", "info");

        try {
            const formData = new FormData();
            formData.append('file', selectedFile);

            const response = await fetch('http://127.0.0.1:8000/generate/image-to-3d', {
                method: 'POST',
                body: formData
            });

            if (!response.ok) {
                throw new Error("Backend generation failed");
            }

            const blob = await response.blob();
            const modelUrl = URL.createObjectURL(blob);
            finishGeneration(modelUrl);
        } catch (err) {
            console.error(err);
            loadingText.innerText = "Generation failed. Is the backend running?";
            if (window.showToast) window.showToast("Model generation failed: " + err.message, "error");
            loadingOverlay.classList.add('is-error');
            setTimeout(() => {
                loadingOverlay.style.display = 'none';
                loadingOverlay.classList.remove('is-error');
                emptyState.style.display = 'flex';
                viewerContainer.style.display = 'none';
                evaluateButtonState();
            }, 4000);
        }
    });

    function finishGeneration(modelUrl) {
        if (window.showToast) window.showToast("3D structure synthesis complete!", "success");
        loadingOverlay.style.display = 'none';
        colorControls.style.display = 'block';

        // Mock prompt generation based on filename to simulate backend AI
        const baseName = selectedFile ? (selectedFile.name.split('.')[0] || "object") : "Generated Object";
        generatedPrompt.style.display = "block";
        generatedPrompt.innerHTML = '<b>Description</b><q></q>';
        generatedPrompt.querySelector('q').textContent = `Photorealistic highly detailed 3D model of ${baseName}, studio lighting, highly polished.`;

        btnGenerate.innerText = "Model ready";

        if (btnDownload) {
            btnDownload.disabled = false;
            btnDownload.dataset.ready = "true";
        }

        initThreeJSViewer(modelUrl);
    }

    // Main Three.js setup for the Viewer
    function initThreeJSViewer(modelUrl) {
        const container = document.getElementById('model-canvas');

        // Clear previous if any
        while (container.firstChild) { container.removeChild(container.firstChild); }

        scene = new THREE.Scene();

        // Camera
        camera = new THREE.PerspectiveCamera(45, container.clientWidth / container.clientHeight, 0.1, 100);
        camera.position.set(0, 2, 5);

        // Renderer
        renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
        renderer.setSize(container.clientWidth, container.clientHeight);
        renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
        renderer.toneMapping = THREE.LinearToneMapping; // Brighter tone mapping
        renderer.toneMappingExposure = 1.0;
        container.appendChild(renderer.domElement);

        // Environment for Glossy Reflections
        const pmremGenerator = new THREE.PMREMGenerator(renderer);
        scene.environment = pmremGenerator.fromScene(new RoomEnvironment(), 0.04).texture;

        // Controls
        controls = new OrbitControls(camera, renderer.domElement);
        controls.enableDamping = true;
        controls.dampingFactor = 0.05;
        controls.autoRotate = true;
        controls.autoRotateSpeed = 2.0;

        // Lighting
        const ambientLight = new THREE.AmbientLight(0xffffff, 1.2); // Brighter base
        scene.add(ambientLight);

        const dirLight = new THREE.DirectionalLight(0xffffff, 2.5); // Stronger main light
        dirLight.position.set(5, 10, 5);
        scene.add(dirLight);

        const fillLight = new THREE.DirectionalLight(0xdfe6ff, 0.8); // cool fill
        fillLight.position.set(-5, 0, -5);
        scene.add(fillLight);

        const rimLight = new THREE.DirectionalLight(0xfff1e0, 1.2); // warm rim
        rimLight.position.set(0, -5, 5);
        scene.add(rimLight);

        // The material we want the user to change colors of
        mainModelMaterial = new THREE.MeshStandardMaterial({
            color: 0xefe6d6, // Default color (bone, matches the active swatch)
            roughness: 0.1,  // VERY LOW for high gloss/reflection
            metalness: 0.8,  // High metalness to reflect the environment fully
            envMapIntensity: 2.0, // Strong environmental reflections
            side: THREE.DoubleSide // Render inward-facing normals too (avoids "invisible" meshes)
        });

        const loader = new GLTFLoader();
        loader.load(modelUrl, (gltf) => {
            currentMesh = gltf.scene;

            // Apply material to all meshes inside and compute normals
            let meshCount = 0;
            currentMesh.traverse((child) => {
                if (child.isMesh) {
                    meshCount++;
                    if (child.geometry) {
                        child.geometry.computeVertexNormals(); // Crucial for reflections
                    }
                    child.material = mainModelMaterial;
                    child.castShadow = true;
                    child.receiveShadow = true;
                }
            });
            console.log(`GLB parsed. Meshes found: ${meshCount}`);

            // Center and scale the model
            const box = new THREE.Box3().setFromObject(currentMesh);
            const size = box.getSize(new THREE.Vector3());
            const maxDim = Math.max(size.x, size.y, size.z);
            console.log("Model bounding-box size:", size.x.toFixed(3), size.y.toFixed(3), size.z.toFixed(3));

            if (meshCount === 0 || !isFinite(maxDim) || maxDim === 0) {
                console.error("Model has no renderable geometry (empty or invalid bounds).");
                if (window.showToast) window.showToast("Model rendered empty (no geometry). Check backend output.", "error");
                if (loadingText) loadingText.innerText = "The model came back empty (see console).";
                loadingOverlay.style.display = 'flex';
                return;
            }

            const center = box.getCenter(new THREE.Vector3());
            const scale = 3 / maxDim; // scale to fit nicely

            currentMesh.scale.set(scale, scale, scale);
            currentMesh.position.sub(center.multiplyScalar(scale));

            scene.add(currentMesh);
        }, undefined, (error) => {
            console.error("Error loading GLTF:", error);
            if (window.showToast) window.showToast("Failed to render 3D model (invalid GLB). Check console (F12).", "error");
            if (loadingText) loadingText.innerText = "The model could not be displayed (see console).";
            loadingOverlay.style.display = 'flex';
            loadingOverlay.classList.add('is-error');
        });

        // Animate
        const animate = () => {
            requestAnimationFrame(animate);
            controls.update();
            renderer.render(scene, camera);
        };
        animate();

        // Handle Viewer Resize
        const resizeObserver = new ResizeObserver(() => {
            if (!container) return;
            camera.aspect = container.clientWidth / container.clientHeight;
            camera.updateProjectionMatrix();
            renderer.setSize(container.clientWidth, container.clientHeight);
        });
        resizeObserver.observe(container);
    }

    // Color controls logic
    function changeModelColor(hexStr) {
        if (mainModelMaterial) {
            // Smooth color transition could be done via GSAP, but setting is fine
            mainModelMaterial.color.set(hexStr);
        }
    }

    swatches.forEach(swatch => {
        swatch.addEventListener('click', (e) => {
            // Update active state
            swatches.forEach(s => s.classList.remove('active'));
            swatch.classList.add('active');

            // Apply color
            const color = swatch.getAttribute('data-color');
            changeModelColor(color);

            // Sync custom input
            customColorInput.value = color.toLowerCase();
        });
    });

    customColorInput.addEventListener('input', (e) => {
        // Deselect swatches
        swatches.forEach(s => s.classList.remove('active'));
        changeModelColor(e.target.value);
    });

    // GLTF Export Logic
    if (btnDownload) {
        btnDownload.addEventListener('click', () => {
            if (!currentMesh) return;
            // Provide feedback
            btnDownload.querySelector('span').textContent = "Exporting…";
            const exporter = new GLTFExporter();
            exporter.parse(
                currentMesh,
                function (gltf) {
                    const blob = new Blob([gltf], { type: 'application/octet-stream' });
                    const url = URL.createObjectURL(blob);
                    const link = document.createElement('a');
                    link.style.display = 'none';
                    link.href = url;
                    link.download = 'neuromesh_generated_model.glb';
                    document.body.appendChild(link);
                    link.click();
                    document.body.removeChild(link);
                    URL.revokeObjectURL(url);
                    btnDownload.querySelector('span').textContent = "Download .glb";
                },
                function (error) {
                    console.error('An error happened during parsing', error);
                    btnDownload.querySelector('span').textContent = "Export failed";
                },
                { binary: true }
            );
        });
    }

});
