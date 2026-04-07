import { initializeApp } from "https://www.gstatic.com/firebasejs/10.8.1/firebase-app.js";
import { getAuth } from "https://www.gstatic.com/firebasejs/10.8.1/firebase-auth.js";
import { getFirestore } from "https://www.gstatic.com/firebasejs/10.8.1/firebase-firestore.js";

const firebaseConfig = {
    apiKey: "AIzaSyCnLZOJfxNv_Uls60PRrkktrYuZ8cLuj-w",
    authDomain: "guardlink-98543.firebaseapp.com",
    projectId: "guardlink-98543",
    storageBucket: "guardlink-98543.firebasestorage.app",
    messagingSenderId: "206486052807",
    appId: "1:206486052807:web:728537ec17665dd9a283e2",
    measurementId: "G-0TWTLNTMEH"
};

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);

export { app, auth, db };
