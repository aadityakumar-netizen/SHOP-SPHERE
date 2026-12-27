import React, { useEffect, useRef, useState } from 'react';
import { X, Save, AlertCircle, Loader2 } from 'lucide-react';
import { Button } from '../design/primitives';
import { PurchaseImage } from './PurchaseSummary';
import { adminError, productDraft, validateProductDraft } from '../utils/adminPresentation';

export default function AdminProductModal({ onClose, onSave, product = null, categories = [] }) {
  const [draft,setDraft]=useState(()=>productDraft(product));
  const [loading,setLoading]=useState(false);
  const [error,setError]=useState('');
  const [uncertain,setUncertain]=useState(false);
  const dialog=useRef(null);
  const busy=useRef(false);
  const active=useRef(true);
  useEffect(()=>{
    active.current=true;
    const element=dialog.current;
    const prior=document.activeElement;
    element.showModal();
    return ()=>{
      active.current=false;
      if(element.open)element.close();
      if(prior?.isConnected)prior.focus();
    };
  },[]);
  const update=(key,value)=>{setDraft(d=>({...d,[key]:value}));setError('');};
  const dismiss=()=>{if(!busy.current)onClose();};
  async function submit(event){
    event.preventDefault();
    if(busy.current||uncertain)return;
    const result=validateProductDraft(draft,product);
    if(result.error){setError(result.error);return;}
    if(product&&!Object.keys(result.payload).length){onClose();return;}
    busy.current=true;setLoading(true);setError('');
    try{
      await onSave(result.payload,product?._id);
      if(active.current)onClose();
    }catch(error){
      if(!active.current)return;
      const definite=[400,409,422].includes(error?.status);
      setUncertain(!definite);
      setError(adminError(error,'The save could not be confirmed. Close this form and refresh the inventory before trying again.'));
    }finally{
      busy.current=false;if(active.current)setLoading(false);
    }
  }

  return <dialog ref={dialog} className="ss-admin-modal" aria-labelledby="admin-product-dialog-title"
    onCancel={e=>{e.preventDefault();dismiss();}}>
    <header><div><h2 id="admin-product-dialog-title">{product?'Edit product':'Add product'}</h2><p>{product?'Update the selected catalogue record.':'Create a new product in the catalogue.'}</p></div>
      <button type="button" className="ss-admin-icon" aria-label="Close product form" disabled={loading} onClick={dismiss}><X size={22}/></button></header>
    <form onSubmit={submit}>
      {error&&<div className="ss-admin-message ss-admin-message--error" role="alert"><AlertCircle size={19}/><span>{error}</span></div>}
      <fieldset disabled={loading||uncertain}>
        <div className="ss-field"><label htmlFor="admin-product-name">Product name</label><input className="ss-input" id="admin-product-name" autoFocus required maxLength={200} value={draft.name} onChange={e=>update('name',e.target.value)}/></div>
        <div className="ss-admin-modal-fields">
          <div className="ss-field"><label htmlFor="admin-product-category">Category</label><input className="ss-input" id="admin-product-category" list="admin-category-options" required maxLength={120} value={draft.category} onChange={e=>update('category',e.target.value)}/>
            <datalist id="admin-category-options">{categories.map(category=><option key={category} value={category}/>)}</datalist></div>
          <div className="ss-field"><label htmlFor="admin-product-price">Price (₹)</label><input className="ss-input" id="admin-product-price" required inputMode="decimal" maxLength={16} value={draft.priceRupees} onChange={e=>update('priceRupees',e.target.value)} placeholder="2499.00"/></div>
          <div className="ss-field"><label htmlFor="admin-product-stock">Stock quantity</label><input className="ss-input" id="admin-product-stock" required inputMode="numeric" maxLength={16} value={draft.stock} onChange={e=>update('stock',e.target.value)}/></div>
        </div>
        {product&&draft.stock!==String(product.stock)&&<p className="ss-admin-form-note">This sets the stock quantity, rather than adding units. Confirm the physical stock count before saving.</p>}
        <div className="ss-field"><label htmlFor="admin-product-image">Image URL</label><div className="ss-admin-image-field"><input className="ss-input" id="admin-product-image" required inputMode="url" value={draft.imageUrl} onChange={e=>update('imageUrl',e.target.value)} placeholder="https://…"/>
          <PurchaseImage product={{imageUrl:/^https?:\/\//i.test(draft.imageUrl)||draft.imageUrl===product?.imageUrl?draft.imageUrl:''}}/></div></div>
        <div className="ss-field"><label htmlFor="admin-product-description">Description</label><textarea className="ss-input" id="admin-product-description" required maxLength={2000} rows={4} value={draft.description} onChange={e=>update('description',e.target.value)} placeholder="Describe the product and its features."/></div>
      </fieldset>
      <footer><Button variant="secondary" onClick={dismiss} disabled={loading}>{uncertain?'Close and refresh':'Cancel'}</Button>
        <Button type="submit" disabled={loading||uncertain}>{loading?<Loader2 className="animate-spin" size={17}/>:<Save size={17}/>} {loading?'Saving…':product?'Save changes':'Create product'}</Button></footer>
    </form>
  </dialog>;
}
