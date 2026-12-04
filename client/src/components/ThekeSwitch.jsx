import { NavLink } from 'react-router-dom';
import { PlusCircle, Undo2 } from 'lucide-react';

/** Große Umschaltung an der Theke: Ausgabe ↔ Rückgabe */
export default function ThekeSwitch() {
  return (
    <div className="theke-switch">
      <NavLink to="/" end className={({ isActive }) => (isActive ? 'active' : '')}>
        <PlusCircle size={20} /> Ausgabe <kbd className="kbd">F2</kbd>
      </NavLink>
      <NavLink to="/rueckgabe" className={({ isActive }) => (isActive ? 'active ret' : '')}>
        <Undo2 size={20} /> Rückgabe <kbd className="kbd">F3</kbd>
      </NavLink>
    </div>
  );
}
