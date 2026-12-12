// Import the functions you need from the SDKs you need
import { initializeApp } from "firebase/app";
import { getAuth, GoogleAuthProvider } from "firebase/auth";
// TODO: Add SDKs for Firebase products that you want to use
// https://firebase.google.com/docs/web/setup#available-libraries

// Your web app's Firebase configuration
const firebaseConfig = {
  apiKey: "AIzaSyBnnZlv5odU9BkM6-TDttfAz1ACrR9CdfU",
  authDomain: "fir-8556b.firebaseapp.com",
  projectId: "fir-8556b",
  storageBucket: "fir-8556b.firebasestorage.app",
  messagingSenderId: "165234485623",
  appId: "1:165234485623:web:f2804aaa2faa8bda025972"
};

// Initialize Firebase
const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const provider = new GoogleAuthProvider();
export { auth, provider };
