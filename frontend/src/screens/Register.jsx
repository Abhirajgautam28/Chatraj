import { useState, useContext, useEffect, useRef, useMemo } from 'react';
import ReCAPTCHA from 'react-google-recaptcha';
import { Link, useNavigate } from 'react-router-dom';
import { UserContext } from '../context/user.context';
import { ThemeContext } from '../context/theme.context';
import { useToast } from '../context/toast.context';
import { getThemeClasses } from '../utils/themeClasses.js';
import axios from '../config/axios';
import { apiErrorMessage } from '../utils/api';
import anime from 'animejs';
import TermsModal from '../components/TermsModal.jsx';
import PrivacyModal from '../components/PrivacyModal.jsx';

const Register = () => {
    const [email, setEmail] = useState('');
    const [password, setPassword] = useState('');
    const [firstName, setFirstName] = useState('');
    const [lastName, setLastName] = useState('');
    const [confirmPassword, setConfirmPassword] = useState('');
    const [googleApiKey, setGoogleApiKey] = useState('');
    const [showOtpModal, setShowOtpModal] = useState(false);
    const [otp, setOtp] = useState('');
    const [acceptTerms, setAcceptTerms] = useState(false);
    const [showTermsModal, setShowTermsModal] = useState(false);
    const [showPrivacyModal, setShowPrivacyModal] = useState(false);
    const { setUser } = useContext(UserContext) || {};
    const { isDarkMode = false, uiTheme = "default" } = useContext(ThemeContext) || {};
    const { showToast } = useToast();
    const navigate = useNavigate();

    const themeStyle = getThemeClasses(uiTheme, isDarkMode);

    const [errorMsg, setErrorMsg] = useState('');
    const [showRecaptcha, setShowRecaptcha] = useState(false);
    // disable reCAPTCHA locally (sitekey often restricted to deployed domain)
    const isLocalhost = typeof window !== 'undefined' && (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1');
    const recaptchaEnabled = import.meta.env.VITE_DISABLE_RECAPTCHA !== 'true' && !isLocalhost;
    const containerRef = useRef(null);
    const modalRef = useRef(null);
    const backgroundShapes = useMemo(() => Array.from({ length: 10 }, (_, i) => ({
        width: `${(i * 13) % 100 + 50}px`,
        height: `${(i * 17) % 100 + 50}px`,
        top: `${(i * 9) % 100}%`,
        left: `${(i * 11) % 100}%`,
        opacity: ((i * 3) % 20 + 10) / 100,
    })), []);
    const lastActiveElementRef = useRef(null);

    useEffect(() => {
        if (containerRef.current) {
            anime({
                targets: '.form-container',
                opacity: [0, 1],
                translateY: [50, 0],
                duration: 800,
                easing: 'easeOutExpo'
            });

            anime({
                targets: '.background-shape',
                scale: [0, 1],
                rotate: '1turn',
                duration: 2000,
                easing: 'easeInOutSine',
                loop: true,
                direction: 'alternate',
                delay: anime.stagger(100)
            });
        }
    }, []);

    function submitHandler(e) {
        e.preventDefault();
        setErrorMsg('');
        if (!acceptTerms) {
            setErrorMsg('You must accept the Terms of Service and Privacy Policy to register.');
            return;
        }
        if (password !== confirmPassword) {
            setErrorMsg('Passwords do not match.');
            return;
        }
        if (password.length < 8) {
            setErrorMsg('Password must be at least 8 characters long.');
            return;
        }
        if (googleApiKey.length < 10) {
            setErrorMsg('Google API Key must be at least 10 characters long.');
            return;
        }
        // If recaptcha is enabled (deployed site), show widget. For local/dev,
        // skip reCAPTCHA and proceed directly to registration to avoid
        // "Localhost not in supported domains" errors.
        if (recaptchaEnabled) {
            setShowRecaptcha(true);
        } else {
            doRegister();
        }
    }

    function handleRecaptcha(token) {
        if (token) {
            // Proceed with registration after reCAPTCHA
            doRegister(token);
        }
    }

    // Manage focus when the recaptcha modal opens and closes to follow
    // accessible dialog patterns: move focus into the dialog and restore
    // it when closed. Use the modal element's keyboard handler instead of
    // a global window listener so Escape handling doesn't leak to other
    // parts of the page or other dialogs.
    useEffect(() => {
        if (showRecaptcha) {
            try {
                lastActiveElementRef.current = typeof document !== 'undefined' ? document.activeElement : null;
            } catch {
                lastActiveElementRef.current = null;
            }
            const focusTimeout = setTimeout(() => {
                try {
                    if (modalRef.current && typeof modalRef.current.focus === 'function') {
                        modalRef.current.focus();
                    }
                } catch {
                    // The modal still closes even if the focus operation is unavailable.
                }
            }, 50);

            return () => {
                clearTimeout(focusTimeout);
            };
        }

        // When modal closes, restore focus to the previously focused element
        if (!showRecaptcha && lastActiveElementRef.current && typeof lastActiveElementRef.current.focus === 'function') {
            try {
                lastActiveElementRef.current.focus();
            } catch {
                // Restore is best-effort if the previously focused node is gone.
            }
            lastActiveElementRef.current = null;
        }
    }, [showRecaptcha]);

    // Extracted registration logic so we can call it directly when
    // reCAPTCHA is intentionally disabled (local dev).
    function doRegister(recaptchaToken) {
        axios.post('/api/users/register', { firstName, lastName, email, password, googleApiKey, recaptchaToken })
            .then((res) => {
                // If server returns OTP (development mode), pre-fill it and
                // show a non-blocking notice so developers can continue.
                if (res.data && res.data.otp) {
                    setOtp(res.data.otp);
                }
                setShowOtpModal(true);
                setShowRecaptcha(false);
            })
            .catch((error) => {
                if (error.response?.status === 409) {
                    setErrorMsg('Email already registered. Please login to your existing account.');
                } else if (error.response?.status === 429) {
                    setErrorMsg('Too many attempts. Please wait a few minutes and try again.');
                } else {
                    setErrorMsg(apiErrorMessage(error, 'Registration failed. Please try again.'));
                }
                setShowRecaptcha(false);
            });
    }


    function handleOtpSubmit(e) {
        e.preventDefault();
        axios.post('/api/users/verify-otp', { email: email.trim(), otp: otp.trim() })
            .then((res) => {
                const responseData = res.data.data || res.data;
                setUser(responseData.user);
                setShowOtpModal(false);
                navigate('/categories', { replace: true });
            })
            .catch((error) => {
                if (error.response?.status === 429) {
                    showToast('Too many invalid attempts. Please register again to get a new OTP.', 'error');
                } else {
                    showToast('Invalid OTP. Please check your email and try again.', 'error');
                }
            });
    }

    return (
        <div ref={containerRef} className={`relative flex items-center justify-center min-h-screen overflow-hidden ${themeStyle.background} transition-colors duration-500`}>
            {errorMsg && (
                <div className="fixed top-8 left-1/2 z-50 -translate-x-1/2 bg-red-600 text-white px-6 py-3 rounded shadow-lg text-center font-semibold animate__animated animate__fadeInDown">
                    {errorMsg}
                </div>
            )}
            {showOtpModal && (
                <div className="fixed inset-0 z-50 flex items-center justify-center bg-black bg-opacity-60">
                    <div className={`rounded-lg shadow-2xl p-8 w-full max-w-sm ${themeStyle.container}`}>
                        <h2 className={`mb-4 text-xl font-bold text-center ${themeStyle.textMain}`}>Enter OTP</h2>
                        <form onSubmit={handleOtpSubmit}>
                            <input
                                type="text"
                                value={otp}
                                onChange={e => setOtp(e.target.value)}
                                className={`w-full py-3 px-4 mb-4 transition duration-300 outline-none ${themeStyle.input}`}
                                placeholder="Enter the OTP sent to your email"
                                required
                            />
                            <button type="submit" className={`w-full py-3 px-4 ${themeStyle.buttonPrimary}`}>Verify OTP</button>
                        </form>
                    </div>
                </div>
            )}
            <div className="absolute inset-0 z-0">
                {backgroundShapes.map((shape, i) => (
                    <div
                        key={i}
                        className="background-shape absolute bg-blue-500 rounded-full"
                        style={shape}
                    />
                ))}
            </div>

            {/* Legal Modals */}
            <TermsModal isOpen={showTermsModal} onRequestClose={() => setShowTermsModal(false)} />
            <PrivacyModal isOpen={showPrivacyModal} onRequestClose={() => setShowPrivacyModal(false)} />

            <div className={`form-container relative z-10 w-full max-w-md p-8 ${themeStyle.container}`}>
                <button
                    type="button"
                    onClick={() => navigate(-1)}
                    className={`absolute left-4 top-4 focus:outline-none ${themeStyle.textMuted}`}
                    aria-label="Go back"
                >
                    <i className="ri-arrow-left-line text-2xl" />
                </button>
                <h2 className={`mb-6 text-3xl font-bold text-center ${themeStyle.textMain}`}>Create an Account</h2>
                <form onSubmit={submitHandler}>
                    <div className="flex gap-4 mb-4">
                        <div className="w-1/2">
                            <label className={`block mb-2 text-sm font-medium ${themeStyle.textMuted}`}>
                                First Name
                            </label>
                            <input
                                type="text"
                                value={firstName}
                                onChange={(e) => setFirstName(e.target.value)}
                                className={`w-full py-3 px-4 transition-all duration-300 outline-none ${themeStyle.input}`}
                                placeholder="John"
                                required
                            />
                        </div>
                        <div className="w-1/2">
                            <label className={`block mb-2 text-sm font-medium ${themeStyle.textMuted}`}>
                                Last Name
                            </label>
                            <input
                                type="text"
                                value={lastName}
                                onChange={(e) => setLastName(e.target.value)}
                                className={`w-full py-3 px-4 transition-all duration-300 outline-none ${themeStyle.input}`}
                                placeholder="Doe"
                                required
                            />
                        </div>
                    </div>
                    <div className="mb-4">
                        <label className={`block mb-2 text-sm font-medium ${themeStyle.textMuted}`}>
                            Email
                        </label>
                        <input
                            type="email"
                            value={email}
                            onChange={(e) => setEmail(e.target.value)}
                            className={`w-full py-3 px-4 transition-all duration-300 outline-none ${themeStyle.input}`}
                            placeholder="your.email@example.com"
                            required
                        />
                    </div>
                    <div className="mb-4">
                        <div className="flex items-center justify-between mb-2">
                            <label className={`text-sm font-medium ${themeStyle.textMuted}`}>
                                Google API Key
                            </label>
                            <a
                                href="https://aistudio.google.com/app/apikey"
                                target="_blank"
                                rel="noopener noreferrer"
                                className="text-xs text-blue-400 hover:underline whitespace-nowrap"
                            >
                                Get API key here
                            </a>
                        </div>
                        <input
                            type="text"
                            value={googleApiKey}
                            onChange={(e) => setGoogleApiKey(e.target.value)}
                            className={`w-full py-3 px-4 transition-all duration-300 outline-none ${themeStyle.input}`}
                            placeholder="Enter your Google API Key"
                            required
                        />
                    </div>
                    <div className="flex gap-4 mb-6">
                        <div className="w-1/2">
                            <label className={`block mb-2 text-sm font-medium ${themeStyle.textMuted}`}>
                                Password
                            </label>
                            <input
                                type="password"
                                value={password}
                                onChange={(e) => setPassword(e.target.value)}
                                className={`w-full py-3 px-4 transition-all duration-300 outline-none ${themeStyle.input}`}
                                placeholder="••••••••"
                                required
                            />
                        </div>
                        <div className="w-1/2">
                            <label className={`block mb-2 text-sm font-medium ${themeStyle.textMuted}`}>
                                Confirm Password
                            </label>
                            <input
                                type="password"
                                value={confirmPassword}
                                onChange={(e) => setConfirmPassword(e.target.value)}
                                className={`w-full py-3 px-4 transition-all duration-300 outline-none ${themeStyle.input}`}
                                placeholder="••••••••"
                                required
                            />
                        </div>
                    </div>

                    <div className="mb-6 flex items-start">
                        <div className="flex items-center h-5">
                            <input
                                id="terms"
                                type="checkbox"
                                checked={acceptTerms}
                                onChange={(e) => setAcceptTerms(e.target.checked)}
                                className="w-4 h-4 text-blue-600 bg-gray-100 border-gray-300 rounded focus:ring-blue-500 focus:ring-2"
                            />
                        </div>
                        <div className="ml-3 text-sm">
                            <label htmlFor="terms" className={`font-medium ${themeStyle.textMain}`}>
                                I accept the{' '}
                                <button type="button" onClick={() => setShowTermsModal(true)} className="text-blue-500 hover:underline focus:outline-none">Terms of Service</button>
                                {' '}and{' '}
                                <button type="button" onClick={() => setShowPrivacyModal(true)} className="text-blue-500 hover:underline focus:outline-none">Privacy Policy</button>
                            </label>
                        </div>
                    </div>

                    <button
                        type="submit"
                        className={`w-full py-3 px-4 font-bold transition duration-300 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-offset-gray-800 focus:ring-blue-500 ${themeStyle.buttonPrimary}`}
                    >
                        Register
                    </button>
                    {showRecaptcha && (
                        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60" role="dialog" aria-modal="true">
                            <div
                                ref={modalRef}
                                onKeyDown={(e) => { if (e.key === 'Escape') setShowRecaptcha(false); }}
                                className={`${isDarkMode ? 'bg-gray-800 text-white' : 'bg-white text-gray-900'} rounded-lg shadow-2xl p-8 w-full max-w-sm flex flex-col items-center`}
                                tabIndex={-1}
                            >
                                <ReCAPTCHA
                                    sitekey={import.meta.env.VITE_RECAPTCHA_SITE_KEY}
                                    onChange={handleRecaptcha}
                                />
                                <button className={`${isDarkMode ? 'mt-4 px-4 py-2 bg-gray-700 text-white rounded' : 'mt-4 px-4 py-2 bg-gray-100 text-gray-900 rounded border'}`} onClick={() => setShowRecaptcha(false)} type="button">Cancel</button>
                            </div>
                        </div>
                    )}
                </form>

                <p className={`mt-6 text-center ${isDarkMode ? 'text-gray-400' : 'text-gray-600'}`}>
                    Already have an account?{' '}
                    <Link to="/login" className="text-blue-400 font-semibold hover:underline">
                        Login
                    </Link>
                </p>
            </div>
        </div>
    );
};

export default Register;