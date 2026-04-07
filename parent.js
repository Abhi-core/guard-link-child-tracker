import { auth } from "./firebase-config.js";
import { createUserWithEmailAndPassword, signInWithEmailAndPassword, updateProfile } from "https://www.gstatic.com/firebasejs/10.8.1/firebase-auth.js";

// THEME LOGIC (Auto-Inherit from index.html)
const currentTheme = localStorage.getItem('theme') || 'light';
document.documentElement.setAttribute('data-theme', currentTheme);

// UI Logic
const container = document.getElementById('authContainer');
const toSignup = document.getElementById('toSignup');
const toLogin = document.getElementById('toLogin');

if (toSignup) {
    toSignup.addEventListener('click', (e) => {
        e.preventDefault();
        container.classList.add('flipped');
    });
}

if (toLogin) {
    toLogin.addEventListener('click', (e) => {
        e.preventDefault();
        container.classList.remove('flipped');
    });
}

// Password Toggle Logic
const togglePassword = (inputId, iconId) => {
    const input = document.getElementById(inputId);
    const icon = document.getElementById(iconId);
    if (input && icon) {
        const type = input.getAttribute('type') === 'password' ? 'text' : 'password';
        input.setAttribute('type', type);
        icon.classList.toggle('fa-eye');
        icon.classList.toggle('fa-eye-slash');
    }
};

const signupToggle = document.getElementById('toggleSignupPassword');
if (signupToggle) signupToggle.addEventListener('click', () => togglePassword('signupPassword', 'toggleSignupPassword'));

const loginToggle = document.getElementById('toggleLoginPassword');
if (loginToggle) loginToggle.addEventListener('click', () => togglePassword('loginPassword', 'toggleLoginPassword'));

// Password Strength Logic
const signupPassword = document.getElementById('signupPassword');
const strengthMeter = document.getElementById('strengthMeter');
const strengthBar = document.getElementById('strengthBar');
const strengthText = document.getElementById('strengthText');

if (signupPassword) {
    signupPassword.addEventListener('input', () => {
        const val = signupPassword.value;
        if (val.length === 0) {
            strengthMeter.style.display = 'none';
            strengthText.style.display = 'none';
            return;
        }

        strengthMeter.style.display = 'block';
        strengthText.style.display = 'block';

        let strength = 0;
        if (val.length >= 6) strength++;
        if (/[0-9]/.test(val)) strength++;
        if (/[^A-Za-z0-9]/.test(val)) strength++;

        strengthBar.className = 'strength-bar';
        if (strength === 1) {
            strengthBar.classList.add('strength-poor');
            strengthText.innerText = 'Strength: Poor';
            strengthText.style.color = 'var(--danger)';
        } else if (strength === 2) {
            strengthBar.classList.add('strength-average');
            strengthText.innerText = 'Strength: Average';
            strengthText.style.color = 'var(--accent)';
        } else if (strength === 3) {
            strengthBar.classList.add('strength-strong');
            strengthText.innerText = 'Strength: Strong';
            strengthText.style.color = 'var(--success)';
        }
    });
}

// Signup Logic
const signupForm = document.getElementById('signupForm');
if (signupForm) {
    signupForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        const name = document.getElementById('signupName').value;
        const email = document.getElementById('signupEmail').value;
        const pass = document.getElementById('signupPassword').value;
        const signupBtn = document.getElementById('signupBtn');

        // Complex validation
        const hasNum = /[0-9]/.test(pass);
        const hasSpec = /[^A-Za-z0-9]/.test(pass);

        if (pass.length < 6 || !hasNum || !hasSpec) {
            document.getElementById('passError').style.display = 'block';
            return;
        }

        try {
            signupBtn.disabled = true;
            signupBtn.innerHTML = 'Registering... <i class="fas fa-spinner fa-spin"></i>';

            const userCredential = await createUserWithEmailAndPassword(auth, email, pass);
            await updateProfile(userCredential.user, { displayName: name });

            showNotification("Account Created", `Welcome to GuardLink, ${name}! Redirecting...`, "success");
            setTimeout(() => window.location.href = 'main.html', 1500);
        } catch (error) {
            console.error(error);
            showNotification("Registration Error", error.message, "error");
            signupBtn.disabled = false;
            signupBtn.innerHTML = 'Register Now <i class="fas fa-check-circle"></i>';
        }
    });
}

// Login Logic
const loginForm = document.getElementById('loginForm');
if (loginForm) {
    loginForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        const email = document.getElementById('loginEmail').value;
        const pass = document.getElementById('loginPassword').value;
        const loginBtn = document.getElementById('loginBtn');

        try {
            loginBtn.disabled = true;
            loginBtn.innerHTML = 'Signing In... <i class="fas fa-spinner fa-spin"></i>';

            await signInWithEmailAndPassword(auth, email, pass);
            showNotification("Login Successful", "Secure session established. Redirecting...", "success");
            setTimeout(() => window.location.href = 'main.html', 1500);
        } catch (error) {
            console.error(error);
            showNotification("Login Failed", "Invalid email or password. Please try again.", "error");
            loginBtn.disabled = false;
            loginBtn.innerHTML = 'Sign In <i class="fas fa-arrow-right"></i>';
        }
    });
}

function showNotification(title, message, type = "success") {
    const container = document.getElementById('notification-container');
    if (!container) return;
    const alertDiv = document.createElement('div');
    alertDiv.className = `custom-alert alert-${type}`;

    const colorMap = {
        success: "#66cdaa",
        error: "#ef4444",
        warning: "#f59e0b"
    };
    const color = colorMap[type] || colorMap.success;

    alertDiv.innerHTML = `
        <svg width="16" height="96" xmlns="http://www.w3.org/2000/svg" class="alert-side-svg">
            <path d="M 8 0 Q 4 4.8, 8 9.6 T 8 19.2 Q 4 24, 8 28.8 T 8 38.4 Q 4 43.2, 8 48 T 8 57.6 Q 4 62.4, 8 67.2 T 8 76.8 Q 4 81.6, 8 86.4 T 8 96 L 0 96 L 0 0 Z" fill="${color}" stroke="${color}" stroke-width="2" stroke-linecap="round"></path>
        </svg>
        <div class="alert-content">
            <p class="alert-title">${title}</p>
            <p class="alert-desc">${message}</p>
        </div>
        <button class="alert-close-btn" onclick="this.parentElement.remove()">
            <svg class="w-7 h-7" fill="none" stroke="mediumseagreen" stroke-width="2" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg" style="width:28px; height:28px; stroke:${color};">
                <path stroke-linecap="round" stroke-linejoin="round" d="M5 13l4 4L19 7"></path>
            </svg>
        </button>
    `;

    container.appendChild(alertDiv);
    setTimeout(() => {
        alertDiv.classList.add('fade-out');
        setTimeout(() => alertDiv.remove(), 500);
    }, 5000);
}

window.addEventListener('load', () => {
    const preloader = document.getElementById('preloader');
    if (preloader) {
        setTimeout(() => {
            preloader.classList.add('hidden');
        }, 1000);
    }
});
