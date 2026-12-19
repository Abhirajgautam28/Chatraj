import useDarkMode from '../hooks/useDarkMode';
import 'remixicon/fonts/remixicon.css';

/** Self-contained light/dark switch backed by the persisted `useDarkMode` hook. */
const DarkModeToggle = () => {
    const [darkMode, setDarkMode] = useDarkMode();
    return (
        <button
            type="button"
            onClick={() => setDarkMode((prev) => !prev)}
            aria-label="Toggle dark mode"
            aria-pressed={darkMode}
            className="rounded-full p-2 border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-800 text-gray-800 dark:text-gray-200 shadow hover:shadow-md transition"
        >
            <i className={darkMode ? 'ri-sun-line text-xl' : 'ri-moon-line text-xl'} />
        </button>
    );
};

export default DarkModeToggle;
