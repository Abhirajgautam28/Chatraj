import { useState, useCallback, useRef, useEffect } from 'react';
import { getWebContainer } from '../config/webContainer';
import { logger } from '../utils/logger';

const MAX_INSTALL_ATTEMPTS = 3;

export const useWebContainer = (fileTree) => {
    const [webContainer, setWebContainer] = useState(null);
    const [iframeUrl, setIframeUrl] = useState(null);
    const [runProcess, setRunProcess] = useState(null);
    const [isRunning, setIsRunning] = useState(false);
    const [booting, setBooting] = useState(false);
    const toastRef = useRef(null);

    const boot = useCallback(async () => {
        if (webContainer || booting) return;
        setBooting(true);
        try {
            const container = await getWebContainer();
            setWebContainer(container);
        } catch (error) {
            logger.error('WebContainer boot failed:', error);
        } finally {
            setBooting(false);
        }
    }, [webContainer, booting]);

    // Register the server-ready listener exactly once per container (not on every run).
    useEffect(() => {
        if (!webContainer) return undefined;
        const unsubscribe = webContainer.on('server-ready', (port, url) => {
            toastRef.current?.('Server is ready!', 'success');
            setIframeUrl(url);
        });
        return () => { if (typeof unsubscribe === 'function') unsubscribe(); };
    }, [webContainer]);

    const runProject = useCallback(async (showToast) => {
        toastRef.current = showToast;
        if (!webContainer) {
            showToast?.("WebContainer is not ready yet.", "warning");
            return;
        }

        setIsRunning(true);
        try {
            await webContainer.mount({
                'package.json': {
                    file: {
                        contents: JSON.stringify({
                            name: 'express-app',
                            version: '1.0.0',
                            scripts: {
                                start: 'node app.js'
                            },
                            dependencies: {
                                express: '^4.18.2'
                            }
                        })
                    }
                },
                ...fileTree
            });

            if (runProcess) {
                await runProcess.kill();
            }

            let installSuccess = false;
            // Every failed attempt (thrown error OR non-zero exit code) consumes one attempt.
            for (let attempt = 1; attempt <= MAX_INSTALL_ATTEMPTS && !installSuccess; attempt++) {
                try {
                    const installProcess = await webContainer.spawn('npm', ['install']);
                    const installExitCode = await installProcess.exit;
                    if (installExitCode === 0) {
                        installSuccess = true;
                        showToast?.('Dependencies installed successfully', 'success');
                    } else {
                        logger.error(`npm install exited with code ${installExitCode} (attempt ${attempt}/${MAX_INSTALL_ATTEMPTS})`);
                    }
                } catch (err) {
                    logger.error(`Install attempt ${attempt}/${MAX_INSTALL_ATTEMPTS} failed:`, err);
                }
                if (!installSuccess && attempt < MAX_INSTALL_ATTEMPTS) {
                    await new Promise(resolve => setTimeout(resolve, 1000));
                }
            }

            if (!installSuccess) {
                throw new Error('Failed to install dependencies after multiple attempts');
            }

            const tempRunProcess = await webContainer.spawn('npm', ['start']);
            setRunProcess(tempRunProcess);
        } catch (error) {
            logger.error('Error running project:', error);
            showToast?.(`Failed to run project: ${error.message}`, 'error');
        } finally {
            setIsRunning(false);
        }
    }, [webContainer, fileTree, runProcess]);

    return {
        webContainer,
        iframeUrl,
        runProject,
        isRunning,
        boot,
        setIframeUrl
    };
};
