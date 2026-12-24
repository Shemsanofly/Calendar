'use strict';
onSend(document.getElementById('login'), async (data, form) => {
  if (await act('login', data)) location.reload();
  else form.elements.password.select();
});
